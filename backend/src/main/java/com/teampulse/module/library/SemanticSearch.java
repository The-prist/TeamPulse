package com.teampulse.module.library;

import com.teampulse.common.exception.BizException;
import com.teampulse.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.TransactionException;
import java.io.IOException;
import java.util.*;
import static com.teampulse.module.library.TextIndex.invalid;

@Slf4j
@Service
final class SemanticSearch {
    static final double MIN_SIMILARITY=0.44;
    private static final int MAX_PASSAGES=512;
    private static final int EXTRA_SENTENCES=128;
    private final Library library;
    private final EmbeddingClient client;
    private final EmbeddingStore store;
    SemanticSearch(Library library,EmbeddingClient client,EmbeddingStore store){
        this.library=library;
        this.client=client;
        this.store=store;
    }

    record Query(String q,List<String> ids){}
    record Match(String id,String locator,String excerpt,int similarity,List<String> entities){}
    static final class CacheFailure extends BizException {
        CacheFailure(){super(ErrorCode.INTERNAL_ERROR,"本机向量缓存读写失败，请稍后重试或使用普通搜索");}
    }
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
            EmbeddingClient.Embeddings query;
            try{query=client.embed(List.of(q));}
            catch(EmbeddingClient.Unsupported legacy){return batch.collapse(client.rank(q,batch.passages()));}
            var vector=query.vectors().get(0);
            var documents=store.load(rows,batch,query.model(),vector.dimensions());
            var missing=new BitSet(documents.length);
            for(int i=0;i<documents.length;i++)if(documents[i]==null)missing.set(i);
            if(!missing.isEmpty()){
                var texts=missing.stream().mapToObj(batch.passages()::get).toList();
                var result=client.embed(texts);
                if(!result.model().equals(query.model())||result.vectors().get(0).dimensions()!=vector.dimensions())
                    throw new EmbeddingClient.InvalidEmbedding();
                int next=0;
                for(int i=missing.nextSetBit(0);i>=0;i=missing.nextSetBit(i+1))documents[i]=result.vectors().get(next++);
                saveMissing(rows,batch,documents,missing,query.model());
            }
            double[] scores=new double[documents.length];
            for(int i=0;i<documents.length;i++)scores[i]=vector.cosine(documents[i]);
            return batch.collapse(scores);
        }catch(DataAccessException|TransactionException failure){
            log.warn("Library semantic search could not read or write its embedding cache");
            throw new CacheFailure();
        }catch(IOException|InterruptedException|RuntimeException e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            throw invalid("本机向量服务暂不可用，请稍后重试或使用普通搜索");
        }
    }
    private void saveMissing(List<Library.Row> rows,Batch batch,EmbeddingVector[] vectors,BitSet missing,String model){
        var writes=new ArrayList<EmbeddingStore.Fragment>();
        var saved=new HashMap<String,BitSet>();
        for(int i=0;i<rows.size();i++){
            var passage=EmbeddingStore.Passage.of(rows.get(i));
            var seen=saved.computeIfAbsent(passage.id(),id->new BitSet());
            var parts=batch.positions().get(i);
            // Keep every complete passage, but just one copy of a shared sentence per file.
            for(int part:parts){
                if(!missing.get(part)||(part!=parts.get(0)&&seen.get(part)))continue;
                writes.add(new EmbeddingStore.Fragment(passage,batch.passages().get(part),vectors[part]));
                seen.set(part);
            }
        }
        store.save(model,writes);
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
