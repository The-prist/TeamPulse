package com.teampulse.module.library;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.databind.JsonNode;
import com.teampulse.common.exception.*;
import com.teampulse.security.SecurityUtils;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.dao.DuplicateKeyException;
import java.util.*;
import java.util.regex.Pattern;
import static com.teampulse.module.library.TextIndex.*;

@Service
public class Library {
    private final JdbcTemplate db;
    Library(JdbcTemplate db){this.db=db;}
    record Space(String key,String name,boolean leader){}
    record Item(String id,String parent,String name,String kind,String category,int size,int revision,
                boolean editable,String updated,List<String> tags,Integer tagVersion){}
    record Link(String kind,long target,String title){}
    record Edit(String name,String parent,String category){}
    record PathSegment(String id,String name){}
    record FolderRequest(List<PathSegment> expectedPath){}
    private record UploadOptions(List<String> tags,String category,List<PathSegment> expectedPath){
        private static final UploadOptions DEFAULT=new UploadOptions(List.of(),null,null);
    }
    record Row(String id,String name,String category,int revision,int seq,String locator,String body,List<String> entities,
               @JsonIgnore long embeddingEpoch){
        Row(String id,String name,String category,int revision,int seq,String locator,String body,List<String> entities){
            this(id,name,category,revision,seq,locator,body,entities,0);
        }
    }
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
            SELECT id,parent_id,name,kind,category,bytes_count,revision,owner_id,updated_at,tags,tag_version
            FROM library_item WHERE trash_at IS NULL AND space_key=? ORDER BY kind='folder' DESC,updated_at DESC,name
            """,(r,i)->{
                String kind=r.getString(4);
                boolean folder=kind.equals("folder");
                return new Item(r.getString(1),r.getString(2),r.getString(3),kind,r.getString(5),
                    r.getInt(6),r.getInt(7),space.leader||r.getLong(8)==me,r.getString(9),
                    folder?List.of():Tags.decode(r.getString(10)),folder?null:r.getInt(11));
            },key);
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
    static String categoryName(String input) {
        String value=name(input);
        if(value.length()>60)throw invalid("分类名称过长");
        return value;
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
    private void reindex(String id,Document doc){
        // 先锁定并更新主记录，再清理依赖旧版本的建议和摘录，与保存建议的加锁顺序一致。
        db.update("DELETE FROM library_insight WHERE item_id=?",id);
        index(id,doc);
    }
    // 路径始于空间根目录，逐层核对原名和父子关系，防止同名替换或目录整体移动。
    private boolean sameFolderPath(List<Item> items,String parent,List<PathSegment> expected){
        if(expected.size()>items.size())return false;
        Map<String,Item> folders=new HashMap<>();
        for(var item:items)if("folder".equals(item.kind))folders.put(item.id,item);
        String current="";
        for(var segment:expected){
            Item item=segment==null?null:folders.get(segment.id);
            if(item==null||!current.equals(item.parent)||!item.name.equals(segment.name))return false;
            current=item.id;
        }
        return current.equals(parent);
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public String createFolder(String key,String parent,String name,FolderRequest request){
        var options=new UploadOptions(List.of(),null,request==null?null:request.expectedPath);
        return create(key,parent,name,null,null,options);
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public String create(String key,String parent,String filename,byte[] bytes,String replace){
        return create(key,parent,filename,bytes,replace,UploadOptions.DEFAULT);
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public String upload(String key,String parent,String filename,byte[] bytes,String replace,List<String> tags,String category){
        return upload(key,parent,filename,bytes,replace,tags,category,null);
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public String upload(String key,String parent,String filename,byte[] bytes,String replace,List<String> tags,String category,
                         List<PathSegment> expectedPath){
        if(replace!=null&&(tags!=null||category!=null))throw invalid("替换文件时不能同时修改标签或分类");
        if(replace!=null&&expectedPath!=null)throw invalid("替换文件时不能指定新的保存路径");
        var options=new UploadOptions(tags==null?List.of():Tags.validate(tags),
            category==null?null:categoryName(category),expectedPath);
        return create(key,parent,filename,bytes,replace,options);
    }
    private String create(String key,String parent,String filename,byte[] bytes,String replace,UploadOptions options){
        String title=name(filename);
        String type=bytes==null?"folder":kind(title);
        if(bytes!=null&&(bytes.length==0||bytes.length>8388608||!title.contains(".")))throw invalid("需要有效扩展名和 8 MB 以内的非空文件");
        access(key);
        var doc=bytes==null?null:parse(type,bytes);
        var items=lock(key);
        if(options.expectedPath!=null&&!sameFolderPath(items,parent,options.expectedPath)){
            throw BizException.of(ErrorCode.CONFLICT,"保存目录已变化或已删除，请刷新文件列表并重新核对保存位置。");
        }
        if(replace!=null){
            var old=find(items,replace,true);
            if(doc==null||!old.kind.equals(type))throw invalid("替换文件须与原格式一致");
            snapshot(replace);
            db.update("UPDATE library_item SET original=?,bytes_count=?,category=IF(manual,category,?),revision=revision+1 WHERE id=?",
                bytes,bytes.length,doc.category(),replace);
            reindex(replace,doc);
            return replace;
        }
        String id=UUID.randomUUID().toString();
        checkParent(items,id,parent);
        String label=options.category!=null?options.category:(doc==null?"":doc.category());
        try{
            db.update("""
                INSERT INTO library_item(id,space_key,parent_id,owner_id,name,kind,category,manual,bytes_count,original,tags)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)
                """,id,key,parent,uid(),title,type,label,
                options.category!=null,bytes==null?0:bytes.length,bytes,Tags.encode(options.tags));
        }catch(DuplicateKeyException e){throw invalid("当前目录已有同名文件或目录");}
        if(doc!=null)index(id,doc);
        return id;
    }
    // 文件和标签版本只能是 JSON 整数，拒绝隐式截断小数或解析字符串。
    static Integer versionNumber(JsonNode value){return value.isInt()?value.intValue():null;}
    record TagChange(@NotBlank(message="请选择文件") String id,
                     @NotNull(message="请提供文件版本") @Positive(message="文件版本无效") Integer revision,
                     @NotNull(message="请提供标签版本") @PositiveOrZero(message="标签版本无效") Integer tagVersion,List<?> tags){
        @JsonCreator(mode=JsonCreator.Mode.DELEGATING)
        TagChange(JsonNode body){
            this(body.path("id").textValue(),versionNumber(body.path("revision")),versionNumber(body.path("tagVersion")),
                tagList(body.path("tags")));
        }
        private static List<String> tagList(JsonNode input){
            if(!input.isArray())return null;
            var values=new ArrayList<String>();
            input.forEach(tag->values.add(tag.textValue()));
            return values;
        }
    }
    record TagBatch(@NotNull(message="请提供标签清单") @Size(min=1,max=60,message="每批可编辑 1 至 60 份文件")
                    List<@NotNull(message="标签修改项不能为空") @Valid TagChange> changes){}
    private static BizException tagConflict(){
        return BizException.of(ErrorCode.CONFLICT,"文件或标签已变更，请刷新后重新编辑");
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public void updateTags(String key,TagBatch batch){
        var items=lock(key);
        var seen=new HashSet<String>();
        List<Object[]> args=new ArrayList<>();
        for(var change:batch.changes){
            if(!seen.add(change.id))throw invalid("文件不能重复");
            var item=find(items,change.id,true);
            if(item.kind.equals("folder"))throw invalid("不能给目录设置标签");
            // 空间锁内核对版本，避免依赖 JDBC 驱动能否返回批次中每一行的更新数。
            if(item.revision!=change.revision||!item.tagVersion.equals(change.tagVersion))throw tagConflict();
            args.add(new Object[]{Tags.encode(Tags.validate(change.tags)),key,item.id,change.revision,change.tagVersion});
        }
        int[] counts=db.batchUpdate("""
            UPDATE library_item SET tags=?,tag_version=tag_version+1
            WHERE space_key=? AND id=? AND trash_at IS NULL AND revision=? AND tag_version=?
            """,args);
        if(Arrays.stream(counts).anyMatch(count->count==0))throw tagConflict();
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public void edit(String key,String id,Edit e){
        var items=lock(key);
        var item=find(items,id,true);
        String title=e.name==null?item.name:name(e.name);
        if(!item.kind.equals("folder")&&(!title.contains(".")||!kind(title).equals(item.kind)))throw invalid("请保留文件扩展名");
        String parent=e.parent==null?item.parent:e.parent;
        checkParent(items,id,parent);
        if(e.category!=null&&item.kind.equals("folder"))throw invalid("请输入有效的文件类别");
        try{
            db.update("UPDATE library_item SET name=?,parent_id=?,category=?,manual=IF(?,1,manual) WHERE id=?",
                title,parent,e.category==null?item.category:categoryName(e.category),e.category!=null,id);
        }catch(DuplicateKeyException x){throw invalid("目标位置已有同名项目");}
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public void delete(String key,String id){
        var items=lock(key);
        find(items,id,true);
        if(items.stream().anyMatch(i->i.parent.equals(id)))throw invalid("请先移出目录中的内容");
        db.update("UPDATE library_item SET trash_at=NOW(),trash_slot=id WHERE id=?",id);
        // Trash/restore keeps the file revision. Retire even in-flight work from before the trash operation.
        db.update("""
            UPDATE library_passage SET embedding_epoch=embedding_epoch+1,prewarm_model=NULL,
                prewarm_failures=0,prewarm_due=NULL WHERE item_id=?
            """,id);
        db.update("DELETE FROM library_embedding WHERE item_id=?",id);
    }
    private void snapshot(String id){
        db.update("""
            INSERT INTO library_version(item_id,revision,name,category,manual,bytes_count,original,tags)
            SELECT id,revision,name,category,manual,bytes_count,original,tags FROM library_item WHERE id=?
            """,id);
    }
    record Version(int revision,String name,String category,int size,String saved){}
    List<Version> versions(String key,String id){
        find(list(key),id,true);
        return db.query("""
            SELECT revision,name,category,bytes_count,saved_at FROM library_version
            WHERE item_id=? ORDER BY revision DESC
            """,(r,i)->new Version(r.getInt(1),r.getString(2),r.getString(3),r.getInt(4),r.getString(5)),id);
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public void revert(String key,String id,int revision){
        var item=find(lock(key),id,true);
        var history=db.query("SELECT original FROM library_version WHERE item_id=? AND revision=?",
            (r,i)->r.getBytes(1),id,revision);
        if(history.isEmpty())throw BizException.of(ErrorCode.NOT_FOUND);
        var doc=parse(item.kind,history.get(0));
        snapshot(id);
        db.update("""
            UPDATE library_item f JOIN library_version v ON f.id=v.item_id
            SET f.original=v.original,f.category=v.category,f.manual=v.manual,
                f.bytes_count=v.bytes_count,f.revision=f.revision+1,f.tags=v.tags,f.tag_version=f.tag_version+1
            WHERE f.id=? AND v.revision=?
            """,id,revision);
        reindex(id,doc);
    }
    record Deleted(String id,String name,String parent,String removed){}
    List<Deleted> trash(String key){
        var space=access(key);
        return db.query("""
            SELECT id,name,parent_id,trash_at FROM library_item
            WHERE space_key=? AND trash_at IS NOT NULL AND (owner_id=? OR ?)
            ORDER BY trash_at DESC,name
            """,(r,i)->new Deleted(r.getString(1),r.getString(2),r.getString(3),r.getString(4)),key,uid(),space.leader);
    }
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public void recycle(String key,String id,boolean purge){
        var items=lock(key);
        var entry=trash(key).stream().filter(t->t.id.equals(id)).findFirst()
            .orElseThrow(()->BizException.of(ErrorCode.NOT_FOUND));
        if(purge){
            db.update("DELETE FROM library_item WHERE id=? AND trash_at IS NOT NULL",id);
            return;
        }
        String parent=items.stream().anyMatch(i->i.id.equals(entry.parent))?entry.parent:"";
        try{
            db.update("UPDATE library_item SET trash_at=NULL,trash_slot='',parent_id=? WHERE id=?",parent,id);
            db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",id);
        }catch(DuplicateKeyException e){throw invalid("恢复位置已有同名项目，请先重命名或移走该项目");}
    }
    List<List<String>> duplicates(String key){
        access(key);
        return db.query("""
            SELECT id,HEX(digest) FROM library_item
            WHERE space_key=? AND trash_at IS NULL AND digest IS NOT NULL ORDER BY digest,updated_at,id
            """,rs->{
                Map<String,List<String>> groups=new LinkedHashMap<>();
                while(rs.next())groups.computeIfAbsent(rs.getString(2),k->new ArrayList<>()).add(rs.getString(1));
                return groups.values().stream().filter(g->g.size()>1).toList();
            },key);
    }

    record Binary(String name,byte[] bytes){}
    Binary download(String key,String id){
        var item=find(list(key),id,false);
        if(item.kind.equals("folder"))throw invalid("请选择文件");
        return new Binary(item.name,db.queryForObject("SELECT original FROM library_item WHERE trash_at IS NULL AND id=? AND space_key=?",byte[].class,id,key));
    }
    // 团队共享是显式发布一份副本，不改变个人文件的权限或自动同步后续修改。
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public String share(String key,String id,String target){
        if(!target.startsWith("t")||!key.startsWith("p"))throw invalid("仅支持个人文件共享到团队");
        access(target);
        var b=download(key,id);
        var src=find(list(key),id,true);
        String copy=create(target,"",b.name,b.bytes,null);
        db.update("UPDATE library_item SET category=?,manual=1 WHERE id=?",src.category,copy);
        return copy;
    }
    record Hit(String id,String locator,String excerpt) {}
    List<Hit> search(String key,String keyword) {
        var items=list(key);
        String term=keyword.strip();
        if(term.isEmpty()||term.length()>120)throw invalid("检索词长度应为 1 至 120 字");
        String normalized=Tags.normalize(term);
        boolean exact=normalized.startsWith("#");
        String needle=exact?normalized.substring(1).strip():normalized;
        if(needle.isEmpty())throw invalid("请输入检索词或标签名");
        List<Hit> hits=exact?new ArrayList<>():searchBody(key,term);
        var matched=new HashSet<String>();
        for(var hit:hits)matched.add(hit.id);
        var pattern=Pattern.compile(Pattern.quote(needle),Pattern.CASE_INSENSITIVE|Pattern.UNICODE_CASE);
        // 标签只作为独立的检索命中，不混入正文索引和模型引用。
        for(var item:items){
            if(matched.contains(item.id))continue;
            for(String tag:item.tags){
                if(exact?tag.equalsIgnoreCase(needle):pattern.matcher(tag).find()){
                    hits.add(new Hit(item.id,"标签","#"+tag));
                    break;
                }
            }
        }
        return hits;
    }
    // Stream adjacent chunks of the same paragraph so a phrase split at 450 characters is still found.
    private List<Hit> searchBody(String key,String term){
        var pattern=Pattern.compile(Pattern.quote(term),Pattern.CASE_INSENSITIVE|Pattern.UNICODE_CASE);
        List<Hit> hits=new ArrayList<>();
        String sql="""
            SELECT f.id,p.locator,p.body FROM library_item f JOIN library_passage p ON f.id=p.item_id
            WHERE f.trash_at IS NULL AND f.space_key=? ORDER BY f.id,p.seq
            """;
        db.query(sql,(org.springframework.jdbc.core.ResultSetExtractor<Void>) rs->{
            String lastId="",lastLoc="",tail="",found="";
            while(rs.next()){
                String id=rs.getString(1), loc=rs.getString(2);
                if(id.equals(found))continue;
                String base=loc.split(" · ",2)[0];
                if(!lastId.equals(id)||!base.equals(lastLoc))tail="";
                String text=tail+rs.getString(3);
                var match=pattern.matcher(text);
                if(match.find()){
                    int from=Math.max(0,match.start()-35),to=Math.min(text.length(),match.end()+55);
                    hits.add(new Hit(id,base,(from>0?"…":"")+text.substring(from,to)+(to<text.length()?"…":"")));
                    found=id;
                }
                lastId=id;
                lastLoc=base;
                tail=text.substring(Math.max(0,text.length()-term.length()+1));
            }
            return null;
        },key);
        return hits;
    }

    record Change(String id,int revision,String parent,String category) {}
    record Batch(List<Change> changes,String destination,boolean move) {}
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public void organize(String key,Batch batch){
        var items=new ArrayList<>(lock(key));
        if(batch.changes()==null||batch.changes().isEmpty()||batch.changes().size()>60)
            throw invalid("每批可整理 1 至 60 份文档");
        var seen=new HashSet<String>();
        String root=Objects.toString(batch.destination(),"");
        for(var c:batch.changes()){
            if(c==null||c.category()==null||!seen.add(c.id()))throw invalid("请核对分类清单");
            var old=find(items,c.id(),true);
            if(old.kind().equals("folder")||old.revision()!=c.revision()||!old.parent().equals(c.parent()))
                throw invalid("文件已变更，请刷新后重新预览");
            String label=categoryName(c.category());
            String dest=old.parent();
            if(batch.move()){
                var folder=items.stream().filter(f->f.parent().equals(root)&&f.name().equals(label)).findFirst();
                if(folder.isPresent()){
                    if(!folder.get().kind().equals("folder"))throw invalid("目标目录存在同名文件："+label);
                    dest=folder.get().id();
                }else{
                    dest=create(key,root,label,null,null);
                    items.add(new Item(dest,root,label,"folder","",0,1,true,"",List.of(),null));
                }
            }
            try{
                db.update("UPDATE library_item SET category=?,manual=1,parent_id=? WHERE id=? AND space_key=?",label,dest,c.id(),key);
            }catch(DuplicateKeyException ex){throw invalid("目标目录已有同名文件，本批次未写入："+old.name());}
        }
    }

    // Same user and space constraints as targets(); do not include another member's worklogs.
    List<String> activity(String key,List<String> ids){
        access(key);
        if(ids==null||ids.isEmpty()||ids.size()>60)throw invalid("请选择 1 至 60 份资料");
        long team=key.startsWith("t")?Long.parseLong(key.substring(1)):0;
        var args=new ArrayList<Object>(List.of(uid(),team,uid(),team,key));
        args.addAll(ids);
        return db.queryForList("""
            SELECT DISTINCT COALESCE(CONCAT('日程 · ',s.title,' · ',CASE s.status WHEN 'done' THEN '已完成'
              WHEN 'doing' THEN '进行中' WHEN 'todo' THEN '待办' ELSE '已取消' END),
              CONCAT('日志 · ',w.log_date,' · ',w.title,' · ',LEFT(w.content,320))) AS summary
            FROM library_item f JOIN library_link l ON f.id=l.item_id
            LEFT JOIN schedule s ON l.target_kind='schedule' AND s.schedule_id=l.target_id
              AND s.creator_id=? AND IFNULL(s.team_id,0)=? AND s.deleted=0
            LEFT JOIN worklog w ON l.target_kind='worklog' AND w.worklog_id=l.target_id
              AND w.creator_id=? AND IFNULL(w.related_team_id,0)=? AND w.deleted=0
            WHERE f.trash_at IS NULL AND f.space_key=? AND (s.schedule_id IS NOT NULL OR w.worklog_id IS NOT NULL) AND f.id IN (
            """+String.join(",",Collections.nCopies(ids.size(),"?"))+") ORDER BY summary",String.class,args.toArray());
    }

    record ExpectedVersion(int revision,int tagVersion){}
    static BizException scopeConflict(){
        return BizException.of(ErrorCode.CONFLICT,"文件或标签已变化，请刷新文件列表并重新核对资料范围。");
    }
    List<Row> rows(String key,List<String> ids){
        return rows(key,ids,null);
    }
    List<Row> rows(String key,List<String> ids,Map<String,ExpectedVersion> expected){
        access(key);
        if(ids==null||ids.isEmpty()||ids.size()>60||ids.stream().anyMatch(Objects::isNull))throw invalid("请选择 1 至 60 份文件");
        var args=new ArrayList<Object>();args.add(key);args.addAll(ids);
        String sql="""
            SELECT f.id,f.name,f.category,f.revision,p.seq,p.locator,p.body,p.entities,p.embedding_epoch,f.tag_version
            FROM library_item f JOIN library_passage p ON f.id=p.item_id
            WHERE f.trash_at IS NULL AND f.space_key=? AND f.id IN (
            """+String.join(",",Collections.nCopies(ids.size(),"?"))+") ORDER BY f.name,f.id,p.seq";
        var rows=db.query(sql,(r,n)->{
            // 在同一条查询中读取原文和两个版本。任何一份不符都不返回本批内容。
            String id=r.getString(1);
            int revision=r.getInt(4);
            if(expected!=null){
                var version=expected.get(id);
                if(version==null||version.revision!=revision||version.tagVersion!=r.getInt(10))throw scopeConflict();
            }
            return new Row(id,r.getString(2),r.getString(3),revision,r.getInt(5),r.getString(6),r.getString(7),
                Arrays.stream(r.getString(8).split("\n")).filter(TextIndex::meaningfulEntity).toList(),r.getLong(9));
        },args.toArray());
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
    @Transactional(isolation=org.springframework.transaction.annotation.Isolation.READ_COMMITTED)
    public void link(String key,String id,String kind,long target,boolean remove){
        var item=find(lock(key),id,true);
        if(item.kind.equals("folder")||targets(key).stream().noneMatch(l->l.kind.equals(kind)&&l.target==target))
            throw invalid("仅可关联本空间中本人创建的日程或日志");
        db.update(remove?"DELETE FROM library_link WHERE item_id=? AND target_kind=? AND target_id=?":
            "INSERT IGNORE INTO library_link(item_id,target_kind,target_id) VALUES(?,?,?)",id,kind,target);
    }
    List<String> related(String key,String kind,long target){
        if(targets(key).stream().noneMatch(l->l.kind.equals(kind)&&l.target==target))return List.of();
        return db.queryForList("SELECT f.id FROM library_item f JOIN library_link l ON f.id=l.item_id WHERE f.trash_at IS NULL AND f.space_key=? AND target_kind=? AND target_id=?",String.class,key,kind,target);
    }
}
