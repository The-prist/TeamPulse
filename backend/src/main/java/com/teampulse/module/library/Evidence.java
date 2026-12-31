package com.teampulse.module.library;

import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import static com.teampulse.module.library.Library.Row;

final class Evidence {
    record Hit(Row row,String reason,double score,boolean linked,boolean continuation,double similarity){
        Hit(Row row,String reason,double score,boolean linked){
            this(row,reason,score,linked,false,0);
        }
    }
    private static final Set<String> FILLER=Set.of("什么","如何","怎么","哪些","请问","是否","可以","是什","的是","一下","在哪","时候","多少","为何");
    private static final Set<String> CONCEPTS=Set.of(TextIndex.TERMS.split(" "));

    // 与图谱的 canonical 保持一致。仅用于匹配，显示名和引用原文不变。
    static String entityKey(String name){
        return Normalizer.normalize(name,Normalizer.Form.NFKC).strip().toLowerCase(Locale.ROOT);
    }

    private static Set<String> matchTerms(String text){
        return Synthesis.terms(entityKey(text));
    }

    private static final Pattern COMPARISON=Pattern.compile(
        "对比|比较|差异|分别|共同|跨项目|其他项目|关联|涉及|以及|和|与|、");

    // 单一具名对象的提问中，同一类型的其他项目不能仅靠用词相似进入候选。
    // 只排除开头明确标注另一对象的片段。无标题的关联材料、涉及两者的片段及比较问题照常检索。
    static List<Row> forQuestion(List<Row> rows,String query){
        String q=entityKey(query);
        if(COMPARISON.matcher(q).find())return rows;
        for(String kind:List.of("项目","系统","平台")){
            if(!q.contains(kind))continue;
            var titled=new HashSet<Row>();
            Set<String> requested=new HashSet<>();
            for(Row r:rows){
                String text=entityKey(r.body());
                for(String name:r.entities()){
                    String entity=entityKey(name);
                    if(entity.length()<2||!TextIndex.meaningfulEntity(entity)||CONCEPTS.contains(entity))continue;
                    String title=entity+kind;
                    if(!text.startsWith(title))continue;
                    titled.add(r);
                    if(q.contains(title))requested.add(title);
                }
            }
            if(requested.size()>1)return rows;
            if(requested.isEmpty())continue;
            String title=requested.iterator().next();
            return rows.stream().filter(r->!titled.contains(r)||entityKey(r.body()).contains(title)).toList();
        }
        return rows;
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
        return retrieve(rows,query,vector,graph,false);
    }

    static List<Hit> retrieve(List<Row> rows,String query,double[] vector,boolean graph,boolean verifiedFields){
        String question=entityKey(query);
        var words=matchTerms(question);
        words.removeAll(FILLER);
        List<Hit> direct=new ArrayList<>();
        List<Hit> partial=new ArrayList<>();
        for(int i=0;i<rows.size();i++){
            var row=rows.get(i);
            var common=matchTerms(row.body());
            common.retainAll(words);
            double sim=vector==null||!Double.isFinite(vector[i])?0:vector[i];
            boolean lexical=!common.isEmpty()&&(common.size()>=2||words.size()<=4||
                row.entities().stream().map(Evidence::entityKey).anyMatch(question::contains));
            // 已核实对象、字段和值的短句可能只写“地址”，与问句中的“地点”没有公共二元词。
            // 它依然参与关键词、向量和图谱排序，不能因向量离线或使用同义字段而丢失。
            if(!verifiedFields&&!lexical&&sim<SemanticSearch.MIN_SIMILARITY){
                if(graph&&!common.isEmpty())partial.add(new Hit(row,"关键词匹配",common.size(),false));
                continue;
            }
            String reason=lexical?"关键词匹配":verifiedFields?"字段匹配":"";
            if(sim>=SemanticSearch.MIN_SIMILARITY)reason+=(reason.isEmpty()?"":" · ")+"语义相似度 "+Math.round(sim*100)+"%";
            direct.add(new Hit(row,reason,common.size()+Math.max(0,sim)*3,false,false,sim));
        }
        direct.sort(Comparator.comparingDouble(Hit::score).reversed());
        if(direct.isEmpty())return direct;
        var references=graph?expand(rows,direct,partial,question,words):List.<Hit>of();
        int limit=graph?6:8;
        List<Hit> result=diversify(direct,limit);
        addContinuation(result,rows,words,limit);
        var used=result.stream().map(h->h.row.id()).collect(Collectors.toSet());
        int linked=0;
        for(var hit:references){
            if(!used.add(hit.row.id()))continue;
            result.add(hit);
            if(++linked>=2)break;
        }
        return result;
    }

    // 问题中已经出现的名称并非新线索。剥离名称和项目类型后，检查候选是否涉及所问内容。
    private static List<Hit> expand(List<Row> rows,List<Hit> direct,List<Hit> partial,
                                    String question,Set<String> words){
        var lead=direct.get(0).row;
        var entities=lead.entities().stream().map(Evidence::entityKey).filter(s->!s.isBlank())
            .distinct().sorted(Comparator.comparingInt(String::length).reversed()).toList();
        String detail=question;
        Map<String,Set<String>> connectors=new HashMap<>();
        var topics=new HashSet<String>();
        String body=entityKey(lead.body());
        for(String e:entities){
            if(question.contains(e)){
                if(!CONCEPTS.contains(e))detail=detail.replace(e," ");
                continue;
            }
            connectors.put(e,new HashSet<>());
            // 即使只出现于两篇资料，学科概念和项目归属也不能单独证明跨文档引用。
            if(CONCEPTS.contains(e)||body.contains(e+"项目")||body.contains(e+"系统")||body.contains(e+"平台"))
                topics.add(e);
        }
        // 先分段再取词，避免把“项目的”末尾两字误作“目的”，也不跨已删除的名称组词。
        var focus=new HashSet<String>();
        for(String part:detail.split("项目|平台|系统|文件|相关|情况|有关|资料|文档|[^\\p{L}\\p{N}]+"))
            focus.addAll(matchTerms(part));
        focus.retainAll(words);
        var leadTerms=matchTerms(lead.body());
        // 用不同文件数衡量区分度，避免同一文件中的多次提及冲淡专有编号。
        if(!connectors.isEmpty())for(var row:rows){
            if(lead.id().equals(row.id()))continue;
            for(String name:row.entities()){
                var docs=connectors.get(entityKey(name));
                if(docs!=null)docs.add(row.id());
            }
        }
        var extra=new HashSet<>(focus);
        extra.removeAll(leadTerms);
        var asked=answerFocus(direct,question);
        if(asked.isEmpty())asked=!detail.equals(question)&&!Collections.disjoint(focus,leadTerms)?focus:words;
        // 单个二字词须同时补充首段未命中的信息，且关联实体只指向这一份其他文件。
        var confirmed=new ArrayList<Hit>();
        for(var hit:partial){
            if(lead.id().equals(hit.row.id()))continue;
            String name=bridge(hit.row,connectors);
            if(name!=null&&connectors.get(entityKey(name)).size()==1
                    &&!Collections.disjoint(extra,matchTerms(hit.row.body())))
                confirmed.add(boost(hit,name,1));
        }
        // 只输入项目名时保留探索性关联。只作参考，不能进入回答引文。
        boolean browse=entities.stream().anyMatch(e->!CONCEPTS.contains(e)
            && (question.equals(e+"项目")||question.equals(e+"平台")||question.equals(e+"系统")));
        var referenceLinks=browse?new HashMap<>(connectors):connectors;
        connectors.keySet().removeAll(topics);
        filterWeakMatches(direct,asked,leadTerms,connectors);
        if(referenceLinks.isEmpty()&&confirmed.isEmpty())return List.of();
        for(int i=1;i<direct.size();i++){
            var hit=direct.get(i);
            if(lead.id().equals(hit.row.id()))continue;
            String name=bridge(hit.row,connectors);
            if(name!=null)direct.set(i,boost(hit,name,connectors.get(entityKey(name)).size()));
        }
        direct.addAll(confirmed);
        direct.subList(1,direct.size()).sort(Comparator.comparingDouble(Hit::score).reversed());
        if(referenceLinks.isEmpty())return List.of();
        var references=new ArrayList<Hit>();
        for(var row:rows){
            if(lead.id().equals(row.id()))continue;
            String bridge=bridge(row,referenceLinks);
            if(bridge!=null&&referenceLinks.get(entityKey(bridge)).size()==1)
                references.add(new Hit(row,"由 [1] 的「"+bridge+"」关联，仅供参考",0,true));
        }
        return references;
    }

    private static void filterWeakMatches(List<Hit> direct,Set<String> asked,Set<String> leadTerms,
                                          Map<String,Set<String>> connectors){
        var first=direct.get(0);
        var covered=new HashSet<>(asked);
        covered.retainAll(leadTerms);
        // 沿用语义检索的相对容差。强改述仍可独立成证，弱语义首条也不抬高门槛。
        double threshold=Math.max(SemanticSearch.MIN_SIMILARITY,Math.min(0.70,first.similarity-0.08));
        direct.subList(1,direct.size()).removeIf(hit->{
            if(first.row.id().equals(hit.row.id()))return false;
            String name=bridge(hit.row,connectors);
            if(name!=null&&connectors.get(entityKey(name)).size()==1)return false;
            var shared=matchTerms(hit.row.body());
            shared.retainAll(asked);
            if(shared.isEmpty())return hit.similarity<threshold||heading(hit.row.body());
            // 仅复述首条少量关键词，且向量也明显较弱。保留补充新问题的片段。
            return threshold>SemanticSearch.MIN_SIMILARITY&&hit.similarity<threshold
                && shared.size()*2<=covered.size()&&covered.containsAll(shared);
        });
    }

    private static Hit boost(Hit hit,String name,int degree){
        return new Hit(hit.row,hit.reason+" · 与 [1] 共享「"+name+"」",hit.score+1.5/degree,false,false,hit.similarity);
    }

    private static String bridge(Row row,Map<String,Set<String>> connectors){
        return row.entities().stream().filter(e->connectors.containsKey(entityKey(e)))
            .min(Comparator.comparingInt(e->connectors.get(entityKey(e)).size())).orElse(null);
    }

    // Word 中引入主题的短段与观察结果常被拆开。仅补入同版、紧邻且有共同上下文的原文。
    private static void addContinuation(List<Hit> result,List<Row> rows,Set<String> words,int limit){
        var first=result.get(0);
        var lead=first.row;
        if(first.score<2 || lead.body().length()>120)return;
        var anchors=matchTerms(lead.body());
        anchors.removeAll(words);
        anchors.removeAll(FILLER);
        if(anchors.isEmpty())return;
        for(var row:rows){
            if(!lead.id().equals(row.id()) || lead.revision()!=row.revision() || row.seq()!=lead.seq()+1)continue;
            int size=row.body().strip().length();
            if(size<8 || size>120 || Collections.disjoint(anchors,matchTerms(row.body())))return;
            if(result.stream().anyMatch(h->lead.id().equals(h.row.id()) && row.body().strip().equals(h.row.body().strip())))return;
            if(result.size()==limit)result.remove(limit-1);
            result.add(Math.min(3,result.size()),new Hit(row,"与 [1] 同一版本的后续段落",0,false,true,0));
            return;
        }
    }

    // 项目名只限定范围。概念本身可能是定义和实验的共同依据，不能一并剔除。
    private static Set<String> answerFocus(List<Hit> hits,String query){
        if(hits.isEmpty())return Set.of();
        String q=entityKey(query);
        String detail=q.replaceFirst("^[\\p{IsHan}]{2,6}?的?(?:项目|系统|平台)","");
        if(detail.equals(q)){
            String subject=hits.stream().filter(h->!h.linked).flatMap(h->h.row.entities().stream())
                .map(Evidence::entityKey).filter(e->e.matches("[\\p{IsHan}]{2,8}")&&!CONCEPTS.contains(e)&&q.startsWith(e))
                .max(Comparator.comparingInt(String::length)).orElse("");
            if(subject.isEmpty())return Set.of();
            detail=q.substring(subject.length());
        }
        var focus=matchTerms(detail.replaceFirst("^[的中]",""));
        focus.removeAll(FILLER);
        if(Collections.disjoint(focus,matchTerms(hits.get(0).row.body())))return Set.of();
        return focus;
    }

    private static boolean heading(String text){
        return text.strip().matches("[^。！？：，、\\r\\n]{1,24}(?:纪要|笔记|讨论|报告|记录|议程|目录|文档)");
    }

    // Only original sentences may enter the answer. The draft influences ordering, never wording.
    static String quote(List<Hit> hits,String query,String draft){
        var wanted=matchTerms(query);
        var focus=answerFocus(hits,query);
        var suggested=matchTerms(draft);
        var quotes=new ArrayList<String>();
        var details=new LinkedHashSet<String>();
        var context=new ArrayList<String>();
        for(int i=0;i<hits.size()&&quotes.size()<4;i++){
            var h=hits.get(i);
            // 低相关候选仍在原文列表中展示，避免把弱语义命中当作补充答案。
            if(h.linked)continue;
            if(i>0&&!h.continuation){
                if(h.score<1.8 || h.row.body().strip().length()<6)continue;
                var shared=matchTerms(h.row.body());
                shared.retainAll(wanted);
                shared.removeAll(FILLER);
                // 仅同名的片段仍可查阅。较强的语义命中可以用不同措辞回答。
                if(heading(h.row.body())||!focus.isEmpty()&&Collections.disjoint(shared,focus)&&h.similarity<0.70)continue;
                if(i>1 && shared.size()<2 && h.score<hits.get(0).score*0.5)continue;
            }
            String best="";
            int high=-1;
            for(String part:h.row.body().split("(?<=[。！？])|\\R")){
                var sentence=part.strip();
                if(sentence.isEmpty())continue;
                if(heading(sentence)&&!sentence.equals(h.row.body().strip()))continue;
                var tokens=matchTerms(sentence);
                int score=0;
                for(String token:tokens)score+=(focus.contains(token)?6:wanted.contains(token)?3:0)+(suggested.contains(token)?1:0);
                if(score>high){best=sentence;high=score;}
            }
            // 短段落保留上下文。PDF 内换行拆成逐行引用，便于逐字回查。
            if(h.row.body().length()<=120){
                for(String line:h.row.body().split("\\R")){
                    var text=line.strip();
                    if(text.isEmpty()||heading(text)&&!text.equals(h.row.body().strip()))continue;
                    var citation=text+" ["+(i+1)+"]";
                    if(text.contains(best)&&!quotes.contains(citation))quotes.add(citation);
                    else if(text.length()>=4&&!Collections.disjoint(focus,matchTerms(text)))details.add(citation);
                    else if(context.size()<4&&text.length()>=7&&!context.contains(citation))context.add(citation);
                }
                continue;
            }
            if(high==0)best=h.row.body();
            if(!best.isBlank())quotes.add(best+" ["+(i+1)+"]");
        }
        // 先补充回答问题的细节，再附其他上下文。短地点、日期等也可单独成行。
        for(var line:details)if(quotes.size()<6&&!quotes.contains(line))quotes.add(line);
        for(var line:context)if(quotes.size()<6&&!quotes.contains(line))quotes.add(line);
        // 扫描件中的短指令也可能以“报告”“记录”结尾。仅当没有其他可引用内容时保留首个直接命中的原文行。
        if(quotes.isEmpty()&&!hits.isEmpty()&&!hits.get(0).linked&&!hits.get(0).continuation){
            hits.get(0).row.body().lines().map(String::strip).filter(line->!line.isEmpty())
                .max(Comparator.comparingLong(line->matchTerms(line).stream().filter(wanted::contains).count()))
                .ifPresent(line->quotes.add(line+" [1]"));
        }
        return String.join("\n",quotes);
    }
}
