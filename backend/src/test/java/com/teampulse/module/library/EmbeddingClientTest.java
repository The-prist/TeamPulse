package com.teampulse.module.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.common.exception.BizException;
import com.teampulse.common.exception.ErrorCode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.transaction.CannotCreateTransactionException;

import java.nio.ByteBuffer;
import java.util.*;

import static com.teampulse.module.library.TestEmbeddingServer.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class EmbeddingClientTest {
    @Test void workerCanBeDisabledWithoutDisablingSearch(){
        var runner=new ApplicationContextRunner().withUserConfiguration(EmbeddingPrewarm.class)
            .withBean(EmbeddingClient.class,()->mock(EmbeddingClient.class))
            .withBean(EmbeddingStore.class,()->mock(EmbeddingStore.class));
        runner.run(context->assertEquals(1,context.getBeansOfType(EmbeddingPrewarm.class).size()));
        runner.withPropertyValues("LIBRARY_EMBEDDING_PREWARM=false").run(context->{
            assertTrue(context.getBeansOfType(EmbeddingPrewarm.class).isEmpty());
            assertNotNull(context.getBean(EmbeddingClient.class));
        });
    }

    @Test void cosineMatchesNodeAndSurvivesBinaryRoundtrip(){
        var query=new EmbeddingVector(new double[]{3,4});
        var restored=EmbeddingVector.decode(query.bytes(),2);
        assertArrayEquals(query.bytes(),restored.bytes());
        assertEquals(1,query.cosine(restored));
        assertEquals(-1,restored.cosine(new EmbeddingVector(new double[]{-3,-4})));
        assertEquals(0,restored.cosine(new EmbeddingVector(new double[]{4,-3})));
        assertEquals(.60,restored.cosine(new EmbeddingVector(new double[]{2,0})),1e-15);
        var zero=new EmbeddingVector(new double[]{0,0});
        assertEquals(1,zero.cosine(zero));
        assertEquals(0,query.cosine(zero));
        assertThrows(IllegalArgumentException.class,()->restored.cosine(new EmbeddingVector(new double[]{1})));
        assertThrows(IllegalArgumentException.class,()->EmbeddingVector.decode(new byte[7],1));
        assertThrows(IllegalArgumentException.class,()->EmbeddingVector.decode(ByteBuffer.allocate(8).putDouble(Double.NaN).array(),1));
        assertThrows(IllegalArgumentException.class,()->new EmbeddingVector(new double[4097]));
    }

    @Test void portCannotChangeHostOrLeaveValidRange(){
        for(String value:List.of("0","65536","-1","abc","1/path","123@remote","1.5","")){
            var env=new MockEnvironment().withProperty("LIBRARY_SEMANTIC_PORT",value);
            assertThrows(IllegalArgumentException.class,()->new EmbeddingClient(new ObjectMapper(),env));
        }
    }

    @Test void rejectsMalformedVectorsAndInconsistentBatches() throws Exception {
        try(var server=new TestEmbeddingServer()){
            var client=server.client();
            for(String array:List.of("null","[]","[[]]","[[1],[2]]","[[null]]","[[\"1\"]]","[[1e9999]]","[[NaN]]")){
                server.embed=texts->new Reply(200,"{\"model\":\""+MODEL+"\",\"vectors\":"+array+"}");
                assertThrows(EmbeddingClient.InvalidEmbedding.class,()->client.embed(List.of("测试")));
            }
            server.embed=texts->new Reply(200,"{\"model\":\""+MODEL+"\",\"vectors\":[[1],[2,3]]}");
            assertThrows(EmbeddingClient.InvalidEmbedding.class,()->client.embed(List.of("一","二")));
            server.embed=texts->vectors("invalid",texts);
            assertThrows(EmbeddingClient.InvalidEmbedding.class,()->client.embed(List.of("测试")));
        }
    }

    @Test void oldAdapterReceivesTheOriginalRankBatchOnlyAfterEmbedNotFound() throws Exception {
        try(var server=new TestEmbeddingServer()){
            server.embed=texts->new Reply(404,"");
            server.rank=new Reply(200,"[0.3,0.87]");
            var store=mock(EmbeddingStore.class);
            var semantic=new SemanticSearch(mock(Library.class),server.client(),store);
            var rows=List.of(SemanticSearchTest.row("file",1,"会议纪要。账户口令遗忘后可通过邮箱重新设置。"));
            assertArrayEquals(new double[]{.87},semantic.score("密码重设",rows));
            assertEquals("密码重设",server.ranked.get("q").asText());
            assertEquals(SemanticSearch.batch(rows).passages(),
                Arrays.asList(new ObjectMapper().treeToValue(server.ranked.get("passages"),String[].class)));
            verifyNoInteractions(store);
            server.rank=new Reply(200,"[null,0.2]");
            assertThrows(BizException.class,()->semantic.score("密码重设",rows));
        }
    }

    @Test @ExtendWith(OutputCaptureExtension.class)
    void storageOutageBacksOffWithoutRetiringAnyPassage(CapturedOutput output) throws Exception {
        try(var server=new TestEmbeddingServer()){
            var store=mock(EmbeddingStore.class);
            var task=new EmbeddingStore.Candidate(new EmbeddingStore.Passage("private-id",1,1,0,"private-body"),0);
            when(store.pending(eq(MODEL),any(),eq(8))).thenReturn(List.of(task));
            doThrow(new DataAccessResourceFailureException("private-connection"))
                .doThrow(new QueryTimeoutException("private-timeout"))
                .doThrow(new CannotCreateTransactionException("private-transaction"))
                .doNothing().when(store).save(eq(MODEL),anyList());
            var worker=new EmbeddingPrewarm(server.client(),store);
            try{
                assertEquals(2000,worker.nextDelayMillis());
                assertEquals(4000,worker.nextDelayMillis());
                assertEquals(8000,worker.nextDelayMillis());
                assertEquals(100,worker.nextDelayMillis());
                verify(store,times(4)).save(eq(MODEL),anyList());
                verify(store,never()).failed(anyString(),any());
                assertEquals(1,output.getAll().lines().filter(line->line.contains("cache storage unavailable")).count());
                assertFalse(output.getAll().contains("private-"));
            }finally{worker.stop();}
        }
    }

    @Test @ExtendWith(OutputCaptureExtension.class)
    void cacheReadFailureHasItsOwnSearchErrorAndHybridFallback(CapturedOutput output) throws Exception {
        try(var server=new TestEmbeddingServer()){
            var library=mock(Library.class);
            var store=mock(EmbeddingStore.class);
            var rows=List.of(SemanticSearchTest.row("a",1,"账户口令遗忘后可通过邮箱重新设置。"));
            var ids=List.of("a");
            when(library.rows("p1",ids)).thenReturn(rows);
            when(store.load(eq(rows),any(),eq(MODEL),eq(2))).thenThrow(new DataAccessResourceFailureException("private-sql"));
            var semantic=new SemanticSearch(library,server.client(),store);
            var ex=assertThrows(SemanticSearch.CacheFailure.class,
                ()->semantic.search("p1",new SemanticSearch.Query("账户口令",ids)));
            assertEquals(ErrorCode.INTERNAL_ERROR,ex.getErrorCode());
            assertEquals("本机向量缓存读写失败，请稍后重试或使用普通搜索",ex.getMessage());
            var synthesis=new Synthesis(new ObjectMapper(),library,new MockEnvironment(),semantic);
            var answer=synthesis.answer("p1",new Synthesis.Request(ids,"ask","账户口令",false,false,true,null,null));
            assertEquals("向量缓存读写失败，已按关键词检索",answer.retrieval());
            assertEquals(rows,answer.sources());
            assertTrue(output.getAll().contains("could not read or write its embedding cache"));
            assertFalse(output.getAll().contains("private-sql"));
        }
    }

    @Test void offlineServiceReportsErrorButHybridAskKeepsLexicalEvidence() throws Exception {
        try(var server=new TestEmbeddingServer()){
            server.embed=texts->new Reply(503,"");
            var library=mock(Library.class);
            var store=mock(EmbeddingStore.class);
            var rows=List.of(SemanticSearchTest.row("a",1,"账户口令遗忘后可通过邮箱重新设置。"));
            var ids=List.of("a");
            when(library.rows("p1",ids)).thenReturn(rows);
            var client=server.client();
            var semantic=new SemanticSearch(library,client,store);
            var ex=assertThrows(BizException.class,()->semantic.search("p1",new SemanticSearch.Query("账户口令",ids)));
            assertTrue(ex.getMessage().contains("向量服务暂不可用"));
            var synthesis=new Synthesis(new ObjectMapper(),library,new MockEnvironment(),semantic);
            var answer=synthesis.answer("p1",new Synthesis.Request(ids,"ask","账户口令",false,false,true,null,null));
            assertEquals(rows,answer.sources());
            assertEquals("向量服务不可用，已按关键词检索",answer.retrieval());
            assertTrue(answer.text().contains("邮箱"));
            assertNull(server.ranked);
            var worker=new EmbeddingPrewarm(client,store);
            try{
                for(long delay:List.of(2000L,4000L,8000L,16000L,32000L,60000L,60000L))assertEquals(delay,worker.nextDelayMillis());
                verifyNoInteractions(store);
            }finally{worker.stop();}
        }
    }
}
