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
    static final double MIN_SIMILARITY=0.44;
    private static final int MAX_PASSAGES=512;
    private static final int EXTRA_SENTENCES=128;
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
        if(rows.size()>MAX_PASSAGES)throw invalid("语义检索最多处理 512 个片段，请缩小目录范围或勾选文件");
        var scores=score(q,rows);
        if(!library.rows(key,input.ids()).equals(rows))throw invalid("资料已变化，请重新检索");
        return matches(rows,scores);
    }
    // Retain the original passage as the unit of citation. A sentence can supply
    // a better score without changing the file revision, locator or quoted text.
    record Batch(List<String> passages,List<List<Integer>> positions){
        double[] collapse(double[] raw){
            if(raw.length!=passages.size())throw new IllegalArgumentException("Unexpected vector count");
            var out=new double[positions.size()];
            for(int i=0;i<out.length;i++){
                double best=Double.NEGATIVE_INFINITY;
                for(int j:positions.get(i))if(Double.isFinite(raw[j]))best=Math.max(best,raw[j]);
                out[i]=Double.isFinite(best)?best:0;
            }
            return out;
        }
    }
    static Batch batch(List<Library.Row> rows){
        if(rows.size()>MAX_PASSAGES)throw invalid("语义检索最多处理 512 个片段，请缩小目录范围或勾选文件");
        var indices=new LinkedHashMap<String,Integer>();
        var positions=new ArrayList<List<Integer>>();
        var fragments=new ArrayList<List<String>>();
        for(var row:rows){
            int full=indices.computeIfAbsent(row.body(),s->indices.size());
            positions.add(new ArrayList<>(List.of(full)));
            fragments.add(Arrays.stream(row.body().split("(?<=[。！？；!?;])|\\R"))
                .map(String::strip).filter(s->s.length()>=10&&!s.equals(row.body())).distinct().toList());
        }
        // Never displace a full passage. Take one sentence from each row per
        // pass and reuse the index of identical content across documents.
        int limit=Math.min(MAX_PASSAGES,indices.size()+EXTRA_SENTENCES);
        for(int n=0; ;n++){
            boolean more=false;
            for(int i=0;i<rows.size();i++){
                var parts=fragments.get(i);
                if(n>=parts.size())continue;
                more=true;
                var sentence=parts.get(n);
                if(indices.size()<limit||indices.containsKey(sentence)){
                    int index=indices.computeIfAbsent(sentence,s->indices.size());
                    positions.get(i).add(index);
                }
            }
            if(!more)break;
        }
        return new Batch(List.copyOf(indices.keySet()),positions);
    }
    double[] score(String q,List<Library.Row> rows){
        var batch=batch(rows);
        try{
            var body=json.writeValueAsBytes(Map.of("q",q,"passages",batch.passages()));
            var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:18994/rank"))
                .timeout(Duration.ofSeconds(55)).header("Content-Type","application/json")
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
            var response=client.send(request,HttpResponse.BodyHandlers.ofByteArray());
            if(response.statusCode()!=200)throw new java.io.IOException();
            return batch.collapse(json.readValue(response.body(),double[].class));
        }catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            throw invalid("本机向量服务暂不可用，请稍后重试或使用普通搜索");
        }
    }
    static List<Match> matches(List<Library.Row> rows,double[] scores){
        Map<String,Match> best=new LinkedHashMap<>();
        double top=Arrays.stream(scores).filter(Double::isFinite).max().orElse(0);
        // Reduce weak matches when there is a clear leader, while allowing
        // paraphrases alongside a verbatim match.
        double threshold=Math.max(MIN_SIMILARITY,Math.min(0.52,top-0.08));
        for(int i=0;i<scores.length;i++){
            if(!Double.isFinite(scores[i])||scores[i]<threshold)continue;
            var r=rows.get(i);
            var hit=new Match(r.id(),r.locator(),r.body(),(int)Math.round(scores[i]*100),r.entities());
            best.merge(r.id(),hit,(a,b)->a.similarity>=b.similarity?a:b);
        }
        return best.values().stream().sorted(Comparator.comparingInt(Match::similarity).reversed()).limit(12).toList();
    }
}
