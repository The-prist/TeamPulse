package com.teampulse.module.library;

import com.teampulse.common.exception.*;
import com.teampulse.security.SecurityUtils;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.dao.DuplicateKeyException;
import java.util.*;
import static com.teampulse.module.library.TextIndex.*;

@Service
public class Library {
    private final JdbcTemplate db;
    Library(JdbcTemplate db){this.db=db;}
    record Space(String key,String name,boolean leader){}
    record Item(String id,String parent,String name,String kind,String category,int size,int revision,
                boolean editable,String updated){}
    record Link(String kind,long target,String title){}
    record Edit(String name,String parent,String category){}
    record Row(String id,String name,String category,int revision,int seq,String locator,String body,List<String> entities){}
    long uid(){return SecurityUtils.currentUserId();}
    List<Space> spaces(){
        var result=new ArrayList<Space>();
        result.add(new Space("p"+uid(),"个人文件",true));
        result.addAll(db.query("""
            SELECT t.team_id,t.team_name,m.team_role FROM team t JOIN team_member m ON t.team_id=m.team_id
            WHERE m.user_id=? AND m.status='active' AND t.deleted=0 ORDER BY t.team_id
            """,(r,n)->new Space("t"+r.getLong(1),r.getString(2),"leader".equals(r.getString(3))),uid()));
        return result;
    }
    Space access(String key){
        return spaces().stream().filter(s->s.key.equals(key)).findFirst().orElseThrow(()->BizException.of(ErrorCode.FORBIDDEN));
    }
    List<Item> list(String key){
        var space=access(key);
        long me=uid();
        return db.query("""
            SELECT id,parent_id,name,kind,category,bytes_count,revision,owner_id,updated_at
            FROM library_item WHERE space_key=? ORDER BY kind='folder' DESC,updated_at DESC,name
            """,(r,i)->new Item(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getString(5),
            r.getInt(6),r.getInt(7),space.leader||r.getLong(8)==me,r.getString(9)),key);
    }
    Item find(List<Item> items,String id,boolean edit){
        var item=items.stream().filter(i->i.id.equals(id)).findFirst().orElseThrow(()->BizException.of(ErrorCode.NOT_FOUND));
        if(edit&&!item.editable)throw BizException.of(ErrorCode.FORBIDDEN);
        return item;
    }
    // 串行化同一空间的树修改，防止移动或删除时产生环和孤立项。
    private List<Item> lock(String key){
        access(key);
        String sql=key.startsWith("t")?"SELECT team_id FROM team WHERE team_id=? FOR UPDATE":
                                      "SELECT user_id FROM user WHERE user_id=? FOR UPDATE";
        db.queryForObject(sql,Long.class,Long.valueOf(key.substring(1)));
        return list(key);
    }
    static String name(String s){
        if(s==null||s.isBlank()||s.length()>150||s.matches(".*[\\\\/:*?\"<>|].*")||s.chars().anyMatch(Character::isISOControl)
            ||s.strip().matches("\\.+"))throw invalid("名称无效，请使用 1 至 150 个普通字符");
        return s.strip();
    }
    static String kind(String s){return s.substring(s.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);}
    void checkParent(List<Item> items,String id,String parent){
        Set<String> visited=new HashSet<>();
        while(!parent.isEmpty()){
            if(parent.equals(id)||!visited.add(parent))throw invalid("目录不能移入自身或子目录");
            var folder=find(items,parent,false);
            if(!folder.kind.equals("folder"))throw invalid("目标不是目录");
            parent=folder.parent;
        }
    }
    void index(String id,Document doc){
        db.update("DELETE FROM library_passage WHERE item_id=?",id);
        int seq=0;
        List<Object[]> args=new ArrayList<>();
        for(var p:doc.passages())args.add(new Object[]{id,++seq,p.locator(),p.body(),String.join("\n",p.entities())});
        db.batchUpdate("INSERT INTO library_passage(item_id,seq,locator,body,entities) VALUES(?,?,?,?,?)",args);
    }
    @Transactional
    public String create(String key,String parent,String filename,byte[] bytes,String replace){
        String title=name(filename);
        String type=bytes==null?"folder":kind(title);
        if(bytes!=null&&(bytes.length==0||bytes.length>8388608||!title.contains(".")))throw invalid("需要有效扩展名和 8 MB 以内的非空文件");
        access(key);
        var doc=bytes==null?null:parse(type,bytes);
        var items=lock(key);
        if(replace!=null){
            var old=find(items,replace,true);
            if(doc==null||!old.kind.equals(type))throw invalid("替换文件须与原格式一致");
            db.update("UPDATE library_item SET original=?,bytes_count=?,category=IF(manual,category,?),revision=revision+1 WHERE id=?",
                bytes,bytes.length,doc.category(),replace);
            index(replace,doc);
            return replace;
        }
        String id=UUID.randomUUID().toString();
        checkParent(items,id,parent);
        try{
            db.update("INSERT INTO library_item(id,space_key,parent_id,owner_id,name,kind,category,bytes_count,original) VALUES(?,?,?,?,?,?,?,?,?)",
                id,key,parent,uid(),title,type,doc==null?"":doc.category(),bytes==null?0:bytes.length,bytes);
        }catch(DuplicateKeyException e){throw invalid("当前目录已有同名文件或目录");}
        if(doc!=null)index(id,doc);
        return id;
    }
    @Transactional
    public void edit(String key,String id,Edit e){
        var items=lock(key);
        var item=find(items,id,true);
        String title=e.name==null?item.name:name(e.name);
        if(!item.kind.equals("folder")&&(!title.contains(".")||!kind(title).equals(item.kind)))throw invalid("请保留文件扩展名");
        String parent=e.parent==null?item.parent:e.parent;
        checkParent(items,id,parent);
        if(e.category!=null&&(e.category.isBlank()||e.category.length()>60||item.kind.equals("folder")))throw invalid("请输入有效的文件类别");
        try{
            db.update("UPDATE library_item SET name=?,parent_id=?,category=?,manual=IF(?,1,manual) WHERE id=?",
                title,parent,e.category==null?item.category:e.category.strip(),e.category!=null,id);
        }catch(DuplicateKeyException x){throw invalid("目标位置已有同名项目");}
    }
    @Transactional
    public void delete(String key,String id){
        var items=lock(key);
        find(items,id,true);
        if(items.stream().anyMatch(i->i.parent.equals(id)))throw invalid("请先移出目录中的内容");
        db.update("DELETE FROM library_item WHERE id=?",id);
    }
    record Binary(String name,byte[] bytes){}
    Binary download(String key,String id){
        var item=find(list(key),id,false);
        if(item.kind.equals("folder"))throw invalid("请选择文件");
        return new Binary(item.name,db.queryForObject("SELECT original FROM library_item WHERE id=? AND space_key=?",byte[].class,id,key));
    }
    // 团队共享是显式发布一份副本，不改变个人文件的权限或自动同步后续修改。
    @Transactional
    public String share(String key,String id,String target){
        if(!target.startsWith("t")||!key.startsWith("p"))throw invalid("仅支持个人文件共享到团队");
        access(target);
        var b=download(key,id);
        var src=find(list(key),id,true);
        String copy=create(target,"",b.name,b.bytes,null);
        db.update("UPDATE library_item SET category=?,manual=1 WHERE id=?",src.category,copy);
        return copy;
    }
    List<Row> rows(String key,List<String> ids){
        access(key);
        if(ids==null||ids.isEmpty()||ids.size()>60||ids.stream().anyMatch(Objects::isNull))throw invalid("请选择 1 至 60 份文件");
        var args=new ArrayList<Object>();args.add(key);args.addAll(ids);
        String sql="""
            SELECT f.id,f.name,f.category,f.revision,p.seq,p.locator,p.body,p.entities
            FROM library_item f JOIN library_passage p ON f.id=p.item_id
            WHERE f.space_key=? AND f.id IN (
            """+String.join(",",Collections.nCopies(ids.size(),"?"))+") ORDER BY f.name,f.id,p.seq";
        var rows=db.query(sql,(r,n)->new Row(r.getString(1),r.getString(2),r.getString(3),r.getInt(4),
            r.getInt(5),r.getString(6),r.getString(7),Arrays.stream(r.getString(8).split("\n")).filter(s->!s.isBlank()).toList()),args.toArray());
        if(rows.stream().map(Row::id).distinct().count()!=new HashSet<>(ids).size())throw BizException.of(ErrorCode.NOT_FOUND);
        return rows;
    }
    List<Link> targets(String key){
        access(key);
        long team=key.startsWith("t")?Long.parseLong(key.substring(1)):0;
        return db.query("""
            SELECT 'schedule',schedule_id,title FROM schedule WHERE deleted=0 AND creator_id=? AND IFNULL(team_id,0)=?
            UNION ALL SELECT 'worklog',worklog_id,title FROM worklog WHERE deleted=0 AND creator_id=? AND IFNULL(related_team_id,0)=?
            """,(r,n)->new Link(r.getString(1),r.getLong(2),r.getString(3)),uid(),team,uid(),team);
    }
    List<Link> links(String key,String id){
        find(list(key),id,false);
        var linked=db.query("SELECT target_kind,target_id FROM library_link WHERE item_id=?",(r,n)->r.getString(1)+r.getLong(2),id);
        return targets(key).stream().filter(l->linked.contains(l.kind+l.target)).toList();
    }
    @Transactional
    public void link(String key,String id,String kind,long target,boolean remove){
        var item=find(lock(key),id,true);
        if(item.kind.equals("folder")||targets(key).stream().noneMatch(l->l.kind.equals(kind)&&l.target==target))
            throw invalid("仅可关联本空间中本人创建的日程或日志");
        db.update(remove?"DELETE FROM library_link WHERE item_id=? AND target_kind=? AND target_id=?":
            "INSERT IGNORE INTO library_link(item_id,target_kind,target_id) VALUES(?,?,?)",id,kind,target);
    }
    List<String> related(String key,String kind,long target){
        if(targets(key).stream().noneMatch(l->l.kind.equals(kind)&&l.target==target))return List.of();
        return db.queryForList("SELECT f.id FROM library_item f JOIN library_link l ON f.id=l.item_id WHERE f.space_key=? AND target_kind=? AND target_id=?",String.class,key,kind,target);
    }
}
