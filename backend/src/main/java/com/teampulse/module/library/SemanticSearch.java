package com.teampulse.module.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import static com.teampulse.module.library.TextIndex.invalid;

@Service
final class SemanticSearch {
    private final Library library;
    private final ObjectMapper json;
    private final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    SemanticSearch(Library library,ObjectMapper json){this.library=library;this.json=json;}

    record Query(String q,List<String> ids){}
    record Match(String id,String locator,String excerpt,int similarity,List<String> entities){}
    List<Match> search(String key,Query input){
        String q=Objects.toString(input.q(),"").strip();
        if(q.length()<2||q.length()>120)throw invalid("请输入 2 至 120 字的检索内容");
        var rows=library.rows(key,input.ids());
        if(rows.size()>512)throw invalid("语义检索最多处理 512 个片段，请缩小目录范围或勾选文件");
        var scores=score(q,rows);
        if(!library.rows(key,input.ids()).equals(rows))throw invalid("资料已变化，请重新检索");
        return matches(rows,scores);
    }
    double[] score(String q,List<Library.Row> rows){
        double[] scores;
        try{
            var body=json.writeValueAsBytes(Map.of("q",q,"passages",rows.stream().map(Library.Row::body).toList()));
            var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:18994/rank"))
                .timeout(Duration.ofSeconds(55)).header("Content-Type","application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            var response=client.send(request,HttpResponse.BodyHandlers.ofByteArray());
            if(response.statusCode()!=200)throw new java.io.IOException();
            scores=json.readValue(response.body(),double[].class);
            if(scores.length!=rows.size())throw new java.io.IOException();
        }catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            throw invalid("本机向量服务暂不可用，请稍后重试或使用普通搜索");
        }
        return scores;
    }
    private List<Match> matches(List<Library.Row> rows,double[] scores){
        Map<String,Match> best=new LinkedHashMap<>();
        for(int i=0;i<scores.length;i++){
            if(!Double.isFinite(scores[i])||scores[i]<0.40)continue;
            var r=rows.get(i);
            var hit=new Match(r.id(),r.locator(),r.body(),(int)Math.round(scores[i]*100),r.entities());
            best.merge(r.id(),hit,(a,b)->a.similarity>=b.similarity?a:b);
        }
        return best.values().stream().sorted(Comparator.comparingInt(Match::similarity).reversed()).limit(12).toList();
    }
}
