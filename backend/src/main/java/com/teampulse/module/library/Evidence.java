package com.teampulse.module.library;

import java.util.*;
import java.util.stream.Collectors;
import static com.teampulse.module.library.Library.Row;
import static com.teampulse.module.library.Synthesis.terms;

final class Evidence {
    record Hit(Row row,String reason,double score,boolean linked){}
    private static final Set<String> FILLER=Set.of("什么","如何","怎么","哪些","请问","是否","可以","是什","的是","一下","在哪","时候","多少","为何");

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
            if(!lexical&&sim<0.44)continue;
            String reason=lexical?"关键词匹配":"";
            if(sim>=0.44)reason+=(lexical?" · ":"")+"语义相似度 "+Math.round(sim*100)+"%";
            direct.add(new Hit(row,reason,common.size()+Math.max(0,sim)*3,false));
        }
        direct.sort(Comparator.comparingDouble(Hit::score).reversed());
        List<Hit> result=new ArrayList<>(direct.stream().limit(graph?6:8).toList());
        if(!graph||result.isEmpty())return result;
        var used=result.stream().map(h->h.row.id()).collect(Collectors.toSet());
        var seed=result.get(0).row;
        int linked=0;
        for(var row:rows){
            if(used.contains(row.id()))continue;
            var bridge=row.entities().stream().filter(seed.entities()::contains).findFirst();
            if(bridge.isPresent()){
                result.add(new Hit(row,"由 [1] 的「"+bridge.get()+"」关联，仅供参考",0,true));
                used.add(row.id());
                if(result.size()>=8||++linked>=2)break;
            }
        }
        return result;
    }

    // Only original sentences may enter the answer. The draft influences ordering, never wording.
    static String quote(List<Hit> hits,String query,String draft){
        var wanted=terms(query);
        var suggested=terms(draft);
        var quotes=new ArrayList<String>();
        for(int i=0;i<hits.size()&&quotes.size()<4;i++){
            var h=hits.get(i);
            if(h.linked)continue;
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
            if(high==0)best=h.row.body();
            if(!best.isBlank())quotes.add(best+" ["+(i+1)+"]");
        }
        return String.join("\n",quotes);
    }
}
