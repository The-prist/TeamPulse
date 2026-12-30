package com.teampulse.module.library;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.common.exception.BizException;
import com.teampulse.common.exception.ErrorCode;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.function.Supplier;

import static com.teampulse.module.library.TextIndex.invalid;

/** 建议独立于已确认的标签。仅在用户明确请求时提取，保存前重新检查原文及权限。 */
@Service
final class FileInsights {
    private final Library library;
    private final Synthesis model;
    private final ObjectMapper json;
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;

    FileInsights(Library library,Synthesis model,ObjectMapper json,JdbcTemplate db,PlatformTransactionManager manager){
        this.library=library;
        this.model=model;
        this.json=json;
        this.db=db;
        transaction=new TransactionTemplate(manager);
        transaction.setIsolationLevel(TransactionTemplate.ISOLATION_READ_COMMITTED);
    }

    record Request(@NotNull(message="请提供文件版本") @Positive(message="文件版本无效") Integer revision,
                   @NotNull(message="请明确选择是否使用模型") Boolean useModel){
        // 禁止 Jackson 将 1 或 "true" 隐式转换成发送正文的授权，或将小数截断为版本号。
        @JsonCreator(mode=JsonCreator.Mode.DELEGATING)
        Request(JsonNode body){
            this(body.path("revision").isInt()?body.get("revision").intValue():null,
                 body.path("useModel").isBoolean()?body.get("useModel").booleanValue():null);
        }
    }
    record Excerpt(int seq,String locator,String text){}
    record Result(int revision,String engine,boolean generated,boolean modelUsed,
                  List<String> modelTags,List<String> tags,List<Excerpt> summary){}

    private record Member(long id,boolean leader){}
    private record File(String id,String kind,long owner,int revision,String parent,int tagVersion,
                        long generation,String result){}
    private record Snapshot(Member member,File file,List<Library.Row> rows){}

    private static BizException conflict(){
        return BizException.of(ErrorCode.CONFLICT,"文件、权限或建议已变化，请刷新后重试");
    }

    private static BizException storageFailure(){
        return BizException.of(ErrorCode.INTERNAL_ERROR,"文件摘要与标签建议读写失败，请稍后重试");
    }

    private <T> T inTransaction(Supplier<T> action){
        try{return transaction.execute(status->action.get());}
        catch(DataAccessException|TransactionException ex){
            // SQL 异常可能含原文或模型输出，不能随审计日志记录。
            throw storageFailure();
        }
    }

    private Member member(String key){
        library.access(key);
        // 登录过滤器只在请求开始时检查账号，慢请求结束时还需核对停用或注销。
        if(db.queryForList("SELECT user_id FROM user WHERE user_id=? AND status='active' AND deleted=0 FOR SHARE",
            Long.class,library.uid()).isEmpty())throw BizException.of(ErrorCode.FORBIDDEN);
        if(key.startsWith("p"))return new Member(library.uid(),true);
        // 与成员移除、降级和团队删除串行化，防止鉴权后到提交前权限被撤销。
        return db.query("""
            SELECT m.id,m.team_role FROM team_member m STRAIGHT_JOIN team t ON t.team_id=m.team_id
            WHERE m.team_id=? AND m.user_id=? AND m.status='active' AND t.deleted=0 FOR SHARE
            """,(rs,n)->new Member(rs.getLong(1),"leader".equals(rs.getString(2))),
            Long.parseLong(key.substring(1)),library.uid()).stream().findFirst()
            .orElseThrow(()->BizException.of(ErrorCode.FORBIDDEN));
    }

    private Snapshot inspect(String key,String id,Integer expected){
        var member=member(key);
        var file=db.query("""
            SELECT f.id,f.kind,f.owner_id,f.revision,f.parent_id,f.tag_version,i.generation,i.result
            FROM library_item f LEFT JOIN library_insight i ON i.item_id=f.id AND i.revision=f.revision
            WHERE f.id=? AND f.space_key=? AND f.trash_at IS NULL FOR UPDATE
            """,(rs,n)->new File(rs.getString(1),rs.getString(2),rs.getLong(3),rs.getInt(4),
            rs.getString(5),rs.getInt(6),rs.getLong(7),rs.getString(8)),id,key)
            .stream().filter(f->id.equals(f.id)).findFirst().orElseThrow(()->BizException.of(ErrorCode.NOT_FOUND));
        if("folder".equals(file.kind))throw invalid("请选择文件");
        if(expected==null)return new Snapshot(member,file,List.of());
        if(!member.leader&&file.owner!=library.uid())throw BizException.of(ErrorCode.FORBIDDEN);
        if(expected!=file.revision)throw conflict();
        // 与库中问答一样用原文逐段核对，含删除再恢复时变化的 passage epoch。
        return new Snapshot(member,file,library.rows(key,List.of(id)));
    }

    Result read(String key,String id){
        var file=inTransaction(()->inspect(key,id,null)).file;
        if(file.result==null)return new Result(file.revision,"",false,false,List.of(),List.of(),List.of());
        try{
            var saved=json.readValue(file.result,Result.class);
            if(saved==null||saved.revision!=file.revision||!saved.generated||saved.tags==null||
                saved.modelTags==null||saved.summary==null||saved.engine==null)throw storageFailure();
            return saved;
        }catch(JsonProcessingException ex){throw storageFailure();}
    }

    Result generate(String key,String id,Request request){
        return generate(key,id,request,model);
    }

    Result generate(String key,String id,Request request,Synthesis model){
        if(request.revision==null||request.revision<1||request.useModel==null)throw invalid("请选择文件版本和提取方式");
        var source=inTransaction(()->inspect(key,id,request.revision));
        // 模型调用、原文筛选和序列化都在两段短事务之间完成。
        var suggested=request.useModel?InsightExtractor.modelTags(source.rows,model,json):List.<String>of();
        var result=new Result(request.revision,request.useModel?model.model:"local",true,request.useModel,
            suggested,InsightExtractor.tags(source.rows,suggested),InsightExtractor.summary(source.rows));
        String encoded;
        try{encoded=json.writeValueAsString(result);}
        catch(JsonProcessingException ex){throw storageFailure();}
        return inTransaction(()->{
            if(!source.equals(inspect(key,id,request.revision)))throw conflict();
            db.update("""
                INSERT INTO library_insight(item_id,revision,result) VALUES(?,?,?) AS incoming
                ON DUPLICATE KEY UPDATE revision=incoming.revision,result=incoming.result,generation=library_insight.generation+1
                """,id,request.revision,encoded);
            return result;
        });
    }
}
