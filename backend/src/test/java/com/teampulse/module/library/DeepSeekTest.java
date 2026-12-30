package com.teampulse.module.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.common.exception.BizException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;
import java.util.ArrayList;
import java.util.concurrent.CompletableFuture;
import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import static org.mockito.Mockito.*;

class DeepSeekTest {
    private final ObjectMapper json=new ObjectMapper();
    private final MockEnvironment env=new MockEnvironment()
        .withProperty("LIBRARY_LLM_URL","http://127.0.0.1:19292/v1/chat/completions")
        .withProperty("LIBRARY_LLM_MODEL","local")
        .withProperty("DEEPSEEK_API_KEY","dummy-test-key");
    private Synthesis ai(){
        return new Synthesis(json,null,env.withProperty("LIBRARY_LLM_PROVIDER","deepseek"),null);
    }
    private String body(HttpRequest request)throws Exception{
        var buffer=new java.io.ByteArrayOutputStream();
        request.bodyPublisher().orElseThrow().subscribe(new java.util.concurrent.Flow.Subscriber<java.nio.ByteBuffer>(){
            public void onSubscribe(java.util.concurrent.Flow.Subscription s){s.request(Long.MAX_VALUE);}
            public void onNext(java.nio.ByteBuffer b){byte[] data=new byte[b.remaining()];b.get(data);buffer.writeBytes(data);}
            public void onComplete(){}
            public void onError(Throwable e){fail(e);}
        });
        return buffer.toString(StandardCharsets.UTF_8);
    }
    @Test void pinnedProviderAndShortOutputs()throws Exception{
        var request=ai().request("系统","示例",true,160);
        assertEquals("https://api.deepseek.com/chat/completions",request.uri().toString());
        assertEquals("Bearer dummy-test-key",request.headers().firstValue("Authorization").orElseThrow());
        assertTrue(request.headers().firstValue("X-TeamPulse-Task").isEmpty());
        var content=body(request);
        assertFalse(content.contains("dummy-test-key"));
        var tree=json.readTree(content);
        assertEquals("deepseek-flash",tree.path("model").asText());
        assertEquals("disabled",tree.at("/thinking/type").asText());
        assertEquals(160,tree.path("max_tokens").asInt());
        assertEquals("示例",tree.at("/messages/1/content").asText());
    }
    @Test void localNeverUsesCloudToken()throws Exception{
        var local=new Synthesis(json,null,env,null);
        local.checkProvider(null);
        var request=local.request("a","b",true,900);
        assertTrue(request.headers().firstValue("Authorization").isEmpty());
        assertEquals("classify",request.headers().firstValue("X-TeamPulse-Task").orElseThrow());
        assertFalse(json.readTree(body(request)).has("thinking"));
    }
    @Test void explicitLocalAndRetryDoNotLeakCloudAuthorization()throws Exception{
        var service=ai();
        assertEquals("local",service.localModel());
        var manual=service.route("local",m->m);
        assertEquals("127.0.0.1",manual.request("system","a",false,900).uri().getHost());
        assertTrue(manual.request("system","a",false,900).headers().firstValue("Authorization").isEmpty());
        for(int status:new int[]{401,402,429,500,503}){
            var calls=new ArrayList<String>();
            var result=service.route("deepseek-flash",m->{
                calls.add(m.model);
                if(m==service)m.checkStatus(status);
                return m;
            });
            assertSame(manual,result);
            assertEquals(java.util.List.of("deepseek-flash","local"),calls);
            assertSame(service,service.route("deepseek-flash",m->m));
        }
    }
    @Test void noRetryOnBusinessFailureOrStaleSelection(){
        var service=ai();
        var problem=TextIndex.invalid("版本变化");
        assertSame(problem,assertThrows(BizException.class,()->service.route(service.model,m->{
            assertSame(service,m);throw problem;
        })));
        assertThrows(BizException.class,()->service.route(null,m->fail()));
        assertThrows(BizException.class,()->service.route("http://example.invalid",m->fail()));
        env.setProperty("LIBRARY_LLM_URL","https://example.invalid/chat/completions");
        assertEquals("",ai().localModel());
    }
    @Test void doubleFailureStopsAfterTwoAttempts(){
        var service=ai();
        var calls=new ArrayList<String>();
        assertThrows(BizException.class,()->service.route(service.model,m->{
            calls.add(m.model);m.checkStatus(503);return null;
        }));
        assertEquals(java.util.List.of("deepseek-flash","local"),calls);
    }
    @Test void networkFailureThenRealResponseParsing(){
        var client=mock(HttpClient.class);
        var calls=new ArrayList<String>();
        doAnswer(invocation->{
            HttpRequest request=invocation.getArgument(0);
            calls.add(request.uri().getHost());
            if(calls.size()==1)return CompletableFuture.failedFuture(new java.io.IOException());
            HttpResponse.BodyHandler<Void> handler=invocation.getArgument(1);
            var response=mock(HttpResponse.class);
            when(response.statusCode()).thenReturn(200);
            var subscriber=handler.apply(mock(HttpResponse.ResponseInfo.class));
            subscriber.onSubscribe(mock(java.util.concurrent.Flow.Subscription.class));
            var bytes="{\"choices\":[{\"message\":{\"content\":\"OK\"}}]}".getBytes(StandardCharsets.UTF_8);
            subscriber.onNext(java.util.List.of(java.nio.ByteBuffer.wrap(bytes)));
            subscriber.onComplete();
            return CompletableFuture.completedFuture(response);
        }).when(client).sendAsync(any(),any());
        var service=new Synthesis(json,null,env.withProperty("LIBRARY_LLM_PROVIDER","deepseek"),null,client);
        var result=service.route(service.model,m->m.chat(new Synthesis.Chat("hi","")));
        assertEquals("OK",result.get("text"));
        assertEquals("local",result.get("engine"));
        assertEquals(java.util.List.of("api.deepseek.com","127.0.0.1"),calls);
    }
    @Test void failClosed(){
        env.setProperty("DEEPSEEK_API_KEY"," ");
        assertThrows(IllegalStateException.class,this::ai);
    }
    @Test void stalePageAndErrors(){
        var service=ai();
        assertThrows(BizException.class,()->service.checkProvider(null));
        assertThrows(BizException.class,()->service.checkProvider("local"));
        service.checkProvider("deepseek-flash");
        service.checkStatus(200);
        for(int status:new int[]{401,402,429,503,500})
            assertFalse(assertThrows(BizException.class,()->service.checkStatus(status)).getMessage().contains("dummy-test-key"));
    }
}
