package com.teampulse.module.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.common.exception.BizException;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static com.teampulse.module.library.EmbeddingStore.*;
import static com.teampulse.module.library.TestEmbeddingServer.*;
import static org.junit.jupiter.api.Assertions.*;

@Testcontainers(disabledWithoutDocker=true)
class EmbeddingPersistenceTest {
    @Container static final MySQLContainer<?> MYSQL=new MySQLContainer<>("mysql:8.0")
        .withDatabaseName("embedding_test").withUsername("root").withPassword("local-test")
        .withUrlParam("rewriteBatchedStatements","true")
        .withCommand("--character-set-server=utf8mb4","--collation-server=utf8mb4_unicode_ci");
    static final String QUESTION="密码重设";
    static final String SENTENCE="账户口令遗忘后可通过邮箱重新设置。";
    static final String BODY="产品迭代进度将在周五公布。"+SENTENCE;
    static final String SPACE="p7";
    static JdbcTemplate db;
    static DataSourceTransactionManager manager;
    static TransactionTemplate tx;
    static Library library;

    @BeforeAll static void upgrade(){
        var source=new DriverManagerDataSource(MYSQL.getJdbcUrl(),MYSQL.getUsername(),MYSQL.getPassword());
        db=new JdbcTemplate(source);
        manager=new DataSourceTransactionManager(source);
        tx=new TransactionTemplate(manager);
        Flyway.configure().dataSource(source).target("12").load().migrate();
        db.update("INSERT INTO user(user_id,username,password,email) VALUES(7,'reader','unused','reader@example.invalid')");
        db.update("INSERT INTO library_item(id,space_key,owner_id,name,kind) VALUES('legacy','p7',7,'legacy.txt','txt')");
        db.update("INSERT INTO library_passage(item_id,seq,locator,body,entities) VALUES('legacy',1,'1',?,'')",BODY);
        Flyway.configure().dataSource(source).load().migrate();
        var store=new EmbeddingStore(db,manager);
        assertEquals(List.of(new Candidate(new Passage("legacy",1,1,0,BODY),0)),store.pending(MODEL,Order.NEWEST,8));
        db.update("DELETE FROM library_item WHERE id='legacy'");
        library=new Library(db){@Override long uid(){return 7;}};
    }

    @AfterEach void clearFiles(){db.update("DELETE FROM library_item WHERE space_key=?",SPACE);}

    private String upload(String text,String replace){
        return tx.execute(status->library.create(SPACE,"",UUID.randomUUID()+".txt",
            text.getBytes(StandardCharsets.UTF_8),replace));
    }
    private int count(String id){
        return db.queryForObject("SELECT COUNT(*) FROM library_embedding WHERE item_id=?",Integer.class,id);
    }
    private Passage current(String id){return Passage.of(library.rows(SPACE,List.of(id)).get(0));}
    private static Fragment full(Passage p){return new Fragment(p,p.body(),new EmbeddingVector(new double[]{1,2}));}
    private SemanticSearch search(TestEmbeddingServer server){
        return new SemanticSearch(library,server.client(),new EmbeddingStore(db,manager));
    }

    @Test void warmupThenQueryCachesSentencesAcrossClientAndAdapterRestart() throws Exception {
        String id=upload(BODY,null);
        var ids=List.of(id);
        var query=new SemanticSearch.Query(QUESTION,ids);
        try(var server=new TestEmbeddingServer()){
            var worker=new EmbeddingPrewarm(server.client(),new EmbeddingStore(db,manager));
            try{
                assertEquals(100,worker.nextDelayMillis());
                assertEquals(List.of(List.of(),List.of(BODY)),server.requests);
                assertEquals(1,count(id));
                assertEquals(3000,worker.nextDelayMillis());
            }finally{worker.stop();}
            server.requests.clear();
            var semantic=search(server);
            assertThrows(BizException.class,()->semantic.search("p8",query));
            assertThrows(BizException.class,()->semantic.search(SPACE,new SemanticSearch.Query(QUESTION,List.of(id,"unknown"))));
            assertTrue(server.requests.isEmpty());
            var matches=semantic.search(SPACE,query);
            assertEquals(1,matches.size());
            assertEquals(60,matches.get(0).similarity());
            assertEquals(BODY,matches.get(0).excerpt());
            assertEquals("第1行",matches.get(0).locator());
            assertEquals(List.of(List.of(QUESTION),List.of("产品迭代进度将在周五公布。",SENTENCE)),server.requests);
            assertEquals(3,count(id));
            assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM library_embedding WHERE fragment_hash=UNHEX(SHA2(?,256))",
                Integer.class,QUESTION));
        }
        try(var restarted=new TestEmbeddingServer()){
            var semantic=search(restarted);
            var synthesis=new Synthesis(new ObjectMapper(),library,new MockEnvironment(),semantic);
            var answer=synthesis.answer(SPACE,new Synthesis.Request(ids,"ask",QUESTION,false,false,true,null,null));
            assertEquals(BODY,answer.sources().get(0).body());
            assertEquals(List.of("语义相似度 60%"),answer.reasons());
            assertTrue(answer.text().contains(SENTENCE));
            assertEquals(List.of(List.of(QUESTION)),restarted.requests);
            assertFalse(new ObjectMapper().valueToTree(answer.sources().get(0)).has("embeddingEpoch"));
            restarted.model="b".repeat(64);
            assertEquals(60,semantic.search(SPACE,query).get(0).similarity());
            assertEquals(List.of(BODY,"产品迭代进度将在周五公布。",SENTENCE),restarted.requests.get(2));
            assertEquals(3,db.queryForObject("SELECT COUNT(*) FROM library_embedding WHERE model_id=?",Integer.class,restarted.model));
            db.update("UPDATE library_embedding SET vector_data=X'00' WHERE fragment_hash=UNHEX(SHA2(?,256))",SENTENCE);
            restarted.requests.clear();
            assertEquals(60,semantic.search(SPACE,query).get(0).similarity());
            assertEquals(List.of(List.of(QUESTION),List.of(SENTENCE)),restarted.requests);
        }
    }

    @Test void repeatedPassagesAcrossFilesAreBatchedOnceAndStillBelongToEachFile() throws Exception {
        var first=upload(String.join("\n",Collections.nCopies(40,BODY)),null);
        var second=upload(BODY,null);
        try(var server=new TestEmbeddingServer()){
            var query=new SemanticSearch.Query(QUESTION,List.of(first,second));
            assertEquals(2,search(server).search(SPACE,query).size());
            assertEquals(List.of(List.of(QUESTION),List.of(BODY,"产品迭代进度将在周五公布。",SENTENCE)),server.requests);
            assertEquals(42,count(first));
            assertEquals(3,count(second));
            tx.executeWithoutResult(status->library.delete(SPACE,first));
            server.requests.clear();
            assertEquals(1,search(server).search(SPACE,new SemanticSearch.Query(QUESTION,List.of(second))).size());
            assertEquals(List.of(List.of(QUESTION)),server.requests);
        }
    }

    @Test void replacementRevertTrashRestoreAndPurgeRejectStaleWrites(){
        var store=new EmbeddingStore(db,manager);
        String id=upload("Case A",null);
        var first=current(id);
        store.save(MODEL,List.of(full(first)));
        assertEquals(1,count(id));
        upload("Case A",id);
        assertEquals(0,count(id));
        store.save(MODEL,List.of(full(first)));
        assertEquals(0,count(id));
        var replacement=current(id);
        db.update("UPDATE library_passage SET body='case a' WHERE item_id=?",id);
        store.save(MODEL,List.of(full(replacement)));
        assertEquals(0,count(id));
        var edited=current(id);
        store.save(MODEL,List.of(full(edited)));
        assertEquals(1,count(id));
        tx.executeWithoutResult(status->library.revert(SPACE,id,1));
        store.save(MODEL,List.of(full(first),full(edited)));
        assertEquals(0,count(id));
        var reverted=current(id);
        assertEquals(3,reverted.revision());
        assertEquals(first.body(),reverted.body());
        store.save(MODEL,List.of(full(reverted)));
        tx.executeWithoutResult(status->library.delete(SPACE,id));
        store.save(MODEL,List.of(full(reverted)));
        assertEquals(0,count(id));
        assertTrue(store.pending(MODEL,Order.NEWEST,8).isEmpty());
        tx.executeWithoutResult(status->library.recycle(SPACE,id,false));
        store.save(MODEL,List.of(full(reverted)));
        assertEquals(0,count(id));
        var restored=current(id);
        assertEquals(reverted.revision(),restored.revision());
        assertNotEquals(reverted.epoch(),restored.epoch());
        store.save(MODEL,List.of(full(restored)));
        assertEquals(1,count(id));
        tx.executeWithoutResult(status->library.delete(SPACE,id));
        tx.executeWithoutResult(status->library.recycle(SPACE,id,true));
        store.save(MODEL,List.of(full(restored)));
        assertEquals(0,count(id));
    }

    @Test void noMixedModelOrDimensionInSingleSearch() throws Exception {
        String id=upload("资料原文",null);
        var query=new SemanticSearch.Query(QUESTION,List.of(id));
        try(var server=new TestEmbeddingServer()){
            var semantic=search(server);
            server.embed=texts->vectors(texts.contains(QUESTION)?MODEL:"b".repeat(64),texts);
            assertThrows(BizException.class,()->semantic.search(SPACE,query));
            server.embed=texts->texts.contains(QUESTION)?vectors(MODEL,texts):
                new Reply(200,"{\"model\":\""+MODEL+"\",\"vectors\":[[1,0,1]]}");
            assertThrows(BizException.class,()->semantic.search(SPACE,query));
            assertEquals(0,count(id));
        }
    }

    @Test void retriesArePerModelAndLateFailuresCannotUndoSuccess(){
        var store=new EmbeddingStore(db,manager);
        String id=upload(BODY,null), next="b".repeat(64);
        for(int n=0;n<2;n++){
            var task=store.pending(MODEL,Order.NEWEST,1).get(0);
            assertEquals(n,task.failures());
            store.failed(MODEL,task);
            assertTrue(store.pending(MODEL,Order.NEWEST,1).isEmpty());
            db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",id);
        }
        var old=store.pending(MODEL,Order.OLDEST,1).get(0);
        assertEquals(2,old.failures());
        var first=store.pending(next,Order.PREVIOUS_MODEL,1).get(0);
        assertEquals(0,first.failures());
        store.failed(next,first);
        store.failed(MODEL,old);
        for(int n=1;n<3;n++){
            db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",id);
            var task=store.pending(next,Order.NEWEST,1).get(0);
            assertEquals(n,task.failures());
            store.failed(next,task);
        }
        db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",id);
        for(var order:Order.values())assertTrue(store.pending(next,order,8).isEmpty());
        assertEquals(3,db.queryForObject("SELECT prewarm_failures FROM library_passage WHERE item_id=?",Integer.class,id));
        var retry=store.pending(MODEL,Order.PREVIOUS_MODEL,1).get(0);
        store.failed(MODEL,retry);
        db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",id);
        var late=store.pending(MODEL,Order.OLDEST,1).get(0);
        store.save(MODEL,List.of(full(late.passage())));
        store.failed(MODEL,late);
        assertEquals(0,db.queryForObject("SELECT prewarm_failures FROM library_passage WHERE item_id=?",Integer.class,id));
        for(var order:Order.values())assertTrue(store.pending(MODEL,order,8).isEmpty());
        assertEquals(1,count(id));
    }

    @Test void boundedWorkerPrioritizesNewFilesAndRetiresOnlyTheBadPassage() throws Exception {
        String old=upload(IntStream.range(0,16).mapToObj(n->"第"+n+"份旧资料").collect(Collectors.joining("\n")),null);
        db.update("UPDATE library_passage SET prewarm_due=NOW(6)-INTERVAL 1 DAY WHERE item_id=?",old);
        String fresh=upload(BODY,null);
        String bad=upload("异常资料",null);
        try(var server=new TestEmbeddingServer()){
            server.embed=texts->texts.contains("异常资料")?new Reply(400,""):vectors(MODEL,texts);
            var store=new EmbeddingStore(db,manager);
            var worker=new EmbeddingPrewarm(server.client(),store);
            try{
                assertEquals(100,worker.nextDelayMillis());
                assertEquals(9,server.requests.size());
                assertEquals(1,count(fresh));
                assertEquals(6,count(old));
                for(int i=0;i<5;i++){
                    db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",bad);
                    worker.nextDelayMillis();
                }
                assertEquals(16,count(old));
                assertEquals(0,count(bad));
                assertEquals(3,server.requests.stream().filter(t->t.contains("异常资料")).count());
                assertEquals(3000,worker.nextDelayMillis());
                assertTrue(store.pending(MODEL,Order.PREVIOUS_MODEL,8).isEmpty());
                server.model="b".repeat(64);
                server.embed=texts->vectors(server.model,texts);
                for(int i=0;i<3;i++)worker.nextDelayMillis();
                assertEquals(18,db.queryForObject("SELECT COUNT(*) FROM library_embedding WHERE model_id=?",Integer.class,server.model));
            }finally{worker.stop();}
        }
    }

    @Test @ExtendWith(OutputCaptureExtension.class)
    void rejectedWriteRetiresOneRowWhileTheRestOfItsBatchProgresses(CapturedOutput output) throws Exception {
        String id=upload("private-rejected\nprivate-success",null);
        db.update("UPDATE library_passage SET prewarm_due=NOW(6)-INTERVAL 1 DAY WHERE item_id=? AND seq=2",id);
        db.execute("""
            CREATE TRIGGER reject_one_vector BEFORE INSERT ON library_embedding FOR EACH ROW
            BEGIN
              IF NEW.seq=1 THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='private-trigger-message';
              END IF;
            END
            """);
        try(var server=new TestEmbeddingServer()){
            var worker=new EmbeddingPrewarm(server.client(),new EmbeddingStore(db,manager));
            try{
                assertEquals(100,worker.nextDelayMillis());
                assertEquals(List.of(List.of(),List.of("private-rejected"),List.of("private-success")),server.requests);
                assertEquals(2,db.queryForObject("SELECT seq FROM library_embedding WHERE item_id=?",Integer.class,id));
                for(int i=0;i<2;i++){
                    db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=? AND seq=1",id);
                    assertEquals(100,worker.nextDelayMillis());
                }
                db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=? AND seq=1",id);
                assertEquals(3000,worker.nextDelayMillis());
                assertEquals(List.of(3,0),db.queryForList(
                    "SELECT prewarm_failures FROM library_passage WHERE item_id=? ORDER BY seq",Integer.class,id));
                assertEquals(3,server.requests.stream().filter(t->t.contains("private-rejected")).count());
                var failure=assertThrows(SemanticSearch.CacheFailure.class,
                    ()->search(server).search(SPACE,new SemanticSearch.Query(QUESTION,List.of(id))));
                assertTrue(failure.getMessage().contains("向量缓存读写失败"));
                assertTrue(output.getAll().contains("rejected cache write"));
                assertFalse(output.getAll().contains("private-"));
                assertFalse(output.getAll().contains(id));
            }finally{worker.stop();}
        }finally{db.execute("DROP TRIGGER reject_one_vector");}
    }

    @Test void distinguishesInterruptedServiceFromOneFailingDocument() throws Exception {
        String id=upload(BODY,null);
        try(var server=new TestEmbeddingServer()){
            var worker=new EmbeddingPrewarm(server.client(),new EmbeddingStore(db,manager));
            try{
                server.embed=texts->server.requests.size()==1?vectors(MODEL,texts):new Reply(503,"");
                assertEquals(2000,worker.nextDelayMillis());
                assertEquals(0,db.queryForObject("SELECT prewarm_failures FROM library_passage WHERE item_id=?",Integer.class,id));
                server.embed=texts->texts.isEmpty()?vectors(MODEL,texts):new Reply(500,"");
                for(int i=0;i<3;i++){
                    db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",id);
                    worker.nextDelayMillis();
                }
                db.update("UPDATE library_passage SET prewarm_due=NOW(6) WHERE item_id=?",id);
                assertEquals(3000,worker.nextDelayMillis());
                assertEquals(3,db.queryForObject("SELECT prewarm_failures FROM library_passage WHERE item_id=?",Integer.class,id));
                assertEquals(0,count(id));
                server.embed=texts->vectors(MODEL,texts);
                assertEquals(1,search(server).search(SPACE,new SemanticSearch.Query(QUESTION,List.of(id))).size());
                assertEquals(3,count(id));
            }finally{worker.stop();}
        }
    }

    @Test void uploadCommitsWhileCpuCallIsPendingAndCannotBeOverwritten() throws Exception {
        String id=upload(BODY,null);
        var started=new CountDownLatch(1);
        var release=new CountDownLatch(1);
        try(var server=new TestEmbeddingServer()){
            server.embed=texts->{
                if(!texts.isEmpty()){
                    started.countDown();
                    try{release.await(10,TimeUnit.SECONDS);}
                    catch(InterruptedException ex){Thread.currentThread().interrupt();}
                }
                return vectors(MODEL,texts);
            };
            var worker=new EmbeddingPrewarm(server.client(),new EmbeddingStore(db,manager));
            var work=CompletableFuture.supplyAsync(worker::nextDelayMillis);
            try{
                assertTrue(started.await(5,TimeUnit.SECONDS));
                assertEquals(id,CompletableFuture.supplyAsync(()->upload("新资料",id)).get(5,TimeUnit.SECONDS));
                release.countDown();
                assertEquals(100,work.get(5,TimeUnit.SECONDS));
                assertEquals(0,count(id));
                assertEquals("新资料",current(id).body());
            }finally{release.countDown();worker.stop();}
        }
    }
}
