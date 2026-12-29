package com.teampulse.module.library;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.springframework.mock.env.MockEnvironment;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;

final class TestEmbeddingServer implements AutoCloseable {
    static final String MODEL="a".repeat(64);
    private final HttpServer server;
    private final ObjectMapper json=new ObjectMapper();
    final List<List<String>> requests=new CopyOnWriteArrayList<>();
    volatile JsonNode ranked;
    volatile String model=MODEL;
    volatile Function<List<String>,Reply> embed=texts->vectors(model,texts);
    volatile Reply rank=new Reply(500,"");

    record Reply(int status,String body){}

    TestEmbeddingServer() throws IOException {
        server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/",exchange->{
            try(exchange){
                var body=json.readTree(exchange.getRequestBody());
                Reply response;
                if(exchange.getRequestURI().getPath().equals("/embed")){
                    var texts=Arrays.asList(json.treeToValue(body.get("texts"),String[].class));
                    requests.add(texts);
                    response=embed.apply(texts);
                }else{
                    ranked=body;
                    response=rank;
                }
                var bytes=response.body().getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(response.status(),bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
    }

    static Reply vectors(String model,List<String> texts){
        var vectors=texts.stream().map(s->switch(s){
            case "密码重设" -> "[1,0]";
            case "账户口令遗忘后可通过邮箱重新设置。" -> "[3,4]";
            default -> "[0,1]";
        }).toList();
        return new Reply(200,"{\"model\":\""+model+"\",\"vectors\":["+String.join(",",vectors)+"]}");
    }

    EmbeddingClient client(){
        var env=new MockEnvironment().withProperty("LIBRARY_SEMANTIC_PORT",String.valueOf(server.getAddress().getPort()));
        return new EmbeddingClient(json,env);
    }

    @Override public void close(){server.stop(0);}
}
