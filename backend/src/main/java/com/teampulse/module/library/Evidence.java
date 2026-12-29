package com.teampulse.module.library;

import java.text.Normalizer;
import java.util.*;
import java.util.stream.Collectors;
import static com.teampulse.module.library.Library.Row;
import static com.teampulse.module.library.Synthesis.terms;

final class Evidence {
    record Hit(Row row,String reason,double score,boolean linked,boolean continuation){
        Hit(Row row,String reason,double score,boolean linked){
            this(row,reason,score,linked,false);
        }
    }
    private static final Set<String> FILLER=Set.of("什么","如何","怎么","哪些","请问","是否","可以","是什","的是","一下","在哪","时候","多少","为何");

    // 与图谱的 canonical 保持一致。仅用于匹配，显示名和引用原文不变。
    static String entityKey(String name){
        return Normalizer.normalize(name,Normalizer.Form.NFKC).strip().toLowerCase(Locale.ROOT);
    }

    // 先保留各文件的最高分片段，再按原排序补足。不同文件共享原句时仍保留出处。
    private static List<Hit> diversify(List<Hit> ranked,int limit){
        var result=new ArrayList<Hit>();
        var extras=new ArrayList<Hit>();
        Map<String,Set<String>> seen=new HashMap<>();
        for(var hit:ranked){
            var bodies=seen.computeIfAbsent(hit.row.id(),id->new HashSet<>());
            if(!bodies.add(hit.row.body().strip()))continue;
            if(bodies.size()==1 && result.size()<4)result.add(hit);
            else extras.add(hit);
            if(result.size()==4 && result.size()+extras.size()>=limit)break;
        }
        result.addAll(extras.subList(0,Math.min(extras.size(),limit-result.size())));
        return result;
    }

    static List<Hit> retrieve(List<Row> rows,String query,double[] vector,boolean graph){
        var words=terms(query);
        words.removeAll(FILLER);
        List<Hit> direct=new ArrayList<>();
        for(int i=0;i<rows.size();i++){
            var row=rows.get(i);
            var common=terms(row.body());
            common.retainAll(words);
            double sim=vector==null||!Double.isFinite(vector[i])?0:vector[i];
            boolean lexical=!common.isEmpty()&&(common.size()>=2||words.size()<=4||
                row.entities().stream().anyMatch(query::contains));
            if(!lexical&&sim<SemanticSearch.MIN_SIMILARITY)continue;
            String reason=lexical?"关键词匹配":"";
            if(sim>=SemanticSearch.MIN_SIMILARITY)reason+=(lexical?" · ":"")+"语义相似度 "+Math.round(sim*100)+"%";
            direct.add(new Hit(row,reason,common.size()+Math.max(0,sim)*3,false));
        }
        direct.sort(Comparator.comparingDouble(Hit::score).reversed());
        // 只对已经命中检索条件的候选重排，独立关联的片段仍只供查阅。
        if(graph&&direct.size()>1){
            var first=direct.get(0);
            var normalizedQuestion=entityKey(query);
            var connectors=first.row.entities().stream().map(Evidence::entityKey)
                .filter(e->!e.isEmpty()&&!normalizedQuestion.contains(e)).collect(Collectors.toSet());
            for(int i=1;i<direct.size();i++){
                var h=direct.get(i);
                if(first.row.id().equals(h.row.id()))continue;
                var bridge=h.row.entities().stream().filter(e->connectors.contains(entityKey(e))).findFirst();
                if(bridge.isPresent())direct.set(i,new Hit(h.row,h.reason+" · 与 [1] 共享「"+bridge.get()+"」",h.score+1.5,false));
            }
            direct.subList(1,direct.size()).sort(Comparator.comparingDouble(Hit::score).reversed());
        }
        int limit=graph?6:8;
        List<Hit> result=diversify(direct,limit);
        if(!result.isEmpty())addContinuation(result,rows,words,limit);
        if(!graph||result.isEmpty())return result;
        var used=result.stream().map(h->h.row.id()).collect(Collectors.toSet());
        var seed=result.get(0).row.entities().stream().map(Evidence::entityKey)
                .filter(s->!s.isEmpty()).collect(Collectors.toSet());
        int linked=0;
        for(var row:rows){
            if(used.contains(row.id()))continue;
            var bridge=row.entities().stream().filter(e->seed.contains(entityKey(e))).findFirst();
            if(bridge.isPresent()){
                result.add(new Hit(row,"由 [1] 的「"+bridge.get()+"」关联，仅供参考",0,true));
                used.add(row.id());
                if(result.size()>=8||++linked>=2)break;
            }
        }
        return result;
    }

    // Word 中引入主题的短段与观察结果常被拆开。仅补入同版、紧邻且有共同上下文的原文。
    private static void addContinuation(List<Hit> result,List<Row> rows,Set<String> words,int limit){
        var first=result.get(0);
        var lead=first.row;
        if(first.score<2 || lead.body().length()>120)return;
        var anchors=terms(lead.body());
        anchors.removeAll(words);
        anchors.removeAll(FILLER);
        if(anchors.isEmpty())return;
        for(var row:rows){
            if(!lead.id().equals(row.id()) || lead.revision()!=row.revision() || row.seq()!=lead.seq()+1)continue;
            int size=row.body().strip().length();
            if(size<8 || size>120 || Collections.disjoint(anchors,terms(row.body())))return;
            if(result.stream().anyMatch(h->lead.id().equals(h.row.id()) && row.body().strip().equals(h.row.body().strip())))return;
            if(result.size()==limit)result.remove(limit-1);
            result.add(Math.min(3,result.size()),new Hit(row,"与 [1] 同一版本的后续段落",0,false,true));
            return;
        }
    }

    // Only original sentences may enter the answer. The draft influences ordering, never wording.
    static String quote(List<Hit> hits,String query,String draft){
        var wanted=terms(query);
        var suggested=terms(draft);
        var quotes=new ArrayList<String>();
        var context=new ArrayList<String>();
        for(int i=0;i<hits.size()&&quotes.size()<4;i++){
            var h=hits.get(i);
            // 低相关候选仍在原文列表中展示，避免把弱语义命中当作补充答案。
            if(h.linked)continue;
            if(i>0&&!h.continuation){
                if(h.score<1.8 || h.row.body().strip().length()<6)continue;
                var shared=terms(h.row.body());
                shared.retainAll(wanted);
                shared.removeAll(FILLER);
                if(i>1 && shared.size()<2 && h.score<hits.get(0).score*0.5)continue;
            }
            String best="";
            int high=-1;
            for(String part:h.row.body().split("(?<=[。！？])|\\R")){
                var sentence=part.strip();
                if(sentence.isEmpty())continue;
                var tokens=terms(sentence);
                int score=0;
                for(String token:tokens)score+=(wanted.contains(token)?3:0)+(suggested.contains(token)?1:0);
                if(score>high){best=sentence;high=score;}
            }
            // 短段落保留上下文。PDF 内换行拆成逐行引用，便于逐字回查。
            if(h.row.body().length()<=120){
                for(String line:h.row.body().split("\\R")){
                    if(context.size()>=4&&!line.contains(best))continue;
                    var text=line.strip();
                    if(text.isEmpty())continue;
                    var citation=text+" ["+(i+1)+"]";
                    if(text.contains(best)&&!quotes.contains(citation))quotes.add(citation);
                    else if(text.length()>=7&&!context.contains(citation))context.add(citation);
                }
                continue;
            }
            if(high==0)best=h.row.body();
            if(!best.isBlank())quotes.add(best+" ["+(i+1)+"]");
        }
        // 先让每篇直接命中的资料有机会提供依据，再补同段的原文。
        for(var line:context)if(quotes.size()<6&&!quotes.contains(line))quotes.add(line);
        return String.join("\n",quotes);
    }
}
