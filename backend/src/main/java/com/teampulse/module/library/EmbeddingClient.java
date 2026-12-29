package com.teampulse.module.library;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;

@Component
final class EmbeddingClient {
    private final ObjectMapper json;
    private final URI base;
    private final HttpClient client=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
        .connectTimeout(Duration.ofSeconds(2)).build();

    EmbeddingClient(ObjectMapper json,Environment env){
        this.json=json;
        String port=env.getProperty("LIBRARY_SEMANTIC_PORT","18994");
        if(!port.matches("[0-9]{1,5}")||Integer.parseInt(port)<1||Integer.parseInt(port)>65535)
            throw new IllegalArgumentException("Invalid LIBRARY_SEMANTIC_PORT");
        base=URI.create("http://127.0.0.1:"+Integer.parseInt(port));
    }

    record Embeddings(String model,List<EmbeddingVector> vectors){}
    static final class Unsupported extends IOException {}
    static final class InvalidEmbedding extends IOException {}

    Embeddings embed(List<String> texts) throws IOException,InterruptedException {
        JsonNode response=post("/embed",Map.of("texts",texts));
        String model=response.path("model").textValue();
        var vectors=response.path("vectors");
        if(model==null||!model.matches("[0-9a-f]{64}")||!vectors.isArray()||vectors.size()!=texts.size())
            throw new InvalidEmbedding();
        var result=new ArrayList<EmbeddingVector>();
        for(var node:vectors){
            int dimensions=node.size();
            if(!node.isArray()||dimensions<1||dimensions>EmbeddingVector.MAX_DIMENSIONS||
                (!result.isEmpty()&&result.get(0).dimensions()!=dimensions))throw new InvalidEmbedding();
            double[] values=numbers(node);
            try{result.add(new EmbeddingVector(values));}
            catch(IllegalArgumentException e){throw new InvalidEmbedding();}
        }
        return new Embeddings(model,List.copyOf(result));
    }

    double[] rank(String q,List<String> passages) throws IOException,InterruptedException {
        var scores=post("/rank",Map.of("q",q,"passages",passages));
        if(!scores.isArray()||scores.size()!=passages.size())throw new InvalidEmbedding();
        return numbers(scores);
    }

    private static double[] numbers(JsonNode array) throws InvalidEmbedding {
        double[] values=new double[array.size()];
        for(int i=0;i<values.length;i++){
            var number=array.get(i);
            if(!number.isNumber()||!Double.isFinite(number.doubleValue()))throw new InvalidEmbedding();
            values[i]=number.doubleValue();
        }
        return values;
    }

    private JsonNode post(String path,Object body) throws IOException,InterruptedException {
        var request=HttpRequest.newBuilder(base.resolve(path)).timeout(Duration.ofSeconds(55))
            .header("Content-Type","application/json")
            .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body))).build();
        var response=client.send(request,HttpResponse.BodyHandlers.ofByteArray());
        int status=response.statusCode();
        if(status==404||status==405)throw new Unsupported();
        if(status==400||status==422)throw new InvalidEmbedding();
        if(status!=200)throw new IOException("Embedding service unavailable");
        try{return json.readTree(response.body());}
        catch(JsonProcessingException ex){throw new InvalidEmbedding();}
    }
}
