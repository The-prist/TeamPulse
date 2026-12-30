package com.teampulse.module.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.common.exception.BizException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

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
