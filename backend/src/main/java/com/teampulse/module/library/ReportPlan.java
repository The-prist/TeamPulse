package com.teampulse.module.library;

import java.util.*;
import java.util.stream.Collectors;
import static com.teampulse.module.library.Library.Row;
import static com.teampulse.module.library.TextIndex.invalid;

final class ReportPlan {
    record Anchor(String id,int revision,int seq){}
    static List<Row> scope(List<Row> rows,List<Anchor> anchors){
        if(anchors==null)return rows;
        if(anchors.isEmpty()||anchors.size()>512||anchors.stream().anyMatch(Objects::isNull))throw invalid("请选择 1 至 512 个图谱片段");
        var wanted=new HashSet<>(anchors);
        var filtered=rows.stream().filter(r->wanted.contains(new Anchor(r.id(),r.revision(),r.seq()))).toList();
        if(filtered.size()!=anchors.size()||
            filtered.stream().map(Row::id).distinct().count()!=rows.stream().map(Row::id).distinct().count())
            throw invalid("引用范围或文件版本已变化，请重新打开图谱");
        return filtered;
    }

    private static Map<String,String> sections(String layout){
        var sections=new LinkedHashMap<String,String>();
        switch(Objects.toString(layout,"")){
            case "课程结课报告" -> {
                sections.put("核心知识","概念|定义|原理|知识点|理论");
                sections.put("实践与应用","实验|实践|操作步骤|应用|案例");
                sections.put("学习反思","反思|不足|改进|收获|难点");
            }
            case "项目验收报告" -> {
                sections.put("交付与验收依据","验收标准|需求|交付|里程碑|上线");
                sections.put("测试与复核","测试|复核|通过率|验证|回归");
                sections.put("遗留问题与跟进","遗留|待办|缺陷|风险|待修复|未完成");
            }
            default -> {
                sections.put("目标与范围","目的|背景|范围|目标|需求");
                sections.put("进展与成果","完成|进展|结果|发现|成果|结论");
                sections.put("后续事项","下一步|待办|改进|风险|计划|待确认");
            }
        }
        return sections;
    }

    static List<Row> select(List<Row> doc,int limit,String title,String layout){
        var words=Synthesis.terms(title);
        var patterns=sections(layout).values().stream().map(java.util.regex.Pattern::compile).toList();
        Map<Row,Integer> scores=new LinkedHashMap<>();
        for(var r:doc){
            var matches=Synthesis.terms(r.body());
            matches.retainAll(words);
            int score=matches.size()*4;
            for(var pattern:patterns)if(pattern.matcher(r.body()).find())score+=2;
            scores.put(r,score);
        }
        return doc.stream().sorted(Comparator.comparingInt((Row r)->scores.get(r)).reversed()
            .thenComparingInt(Row::seq)).limit(limit).sorted(Comparator.comparingInt(Row::seq)).toList();
    }

    static String sections(List<Row> rows,String layout){
        var out=new StringBuilder();
        Map<String,Map<String,Integer>> topics=new LinkedHashMap<>();
        Map<String,String> labels=new HashMap<>();
        for(int i=0;i<rows.size();i++){
            var r=rows.get(i);
            for(var entity:r.entities()){
                String key=Evidence.entityKey(entity);
                if(key.isEmpty())continue;
                labels.putIfAbsent(key,entity.strip());
                topics.computeIfAbsent(key,k->new LinkedHashMap<>()).putIfAbsent(r.id(),i+1);
            }
        }
        var shared=topics.entrySet().stream().filter(e->e.getValue().size()>1)
            .sorted(Comparator.comparingInt((Map.Entry<String,Map<String,Integer>> e)->e.getValue().size()).reversed())
            .limit(6).toList();
        if(!shared.isEmpty()){
            out.append("\n\n## 跨文档共同主题\n");
            for(var e:shared){
                var refs=e.getValue().values().stream().map(i->"["+i+"]").collect(Collectors.joining(" "));
                out.append("- ").append(labels.get(e.getKey())).append(" · ").append(e.getValue().size()).append(" 份资料 ").append(refs).append("\n");
            }
        }
        var used=new HashSet<String>();
        for(var section:sections(layout).entrySet()){
            var pattern=java.util.regex.Pattern.compile(section.getValue());
            var quotes=new ArrayList<String>();
            var seen=new HashSet<String>();
            for(int i=0;i<rows.size()&&quotes.size()<4;i++){
                var row=rows.get(i);
                if(seen.contains(row.id()))continue;
                for(var part:row.body().split("(?<=[。！？])|\\R")){
                    var text=part.strip();
                    if(pattern.matcher(text).find()&&used.add(text)){
                        quotes.add("- "+text+" ["+(i+1)+"]");
                        seen.add(row.id());
                        break;
                    }
                }
            }
            if(!quotes.isEmpty())out.append("\n\n## ").append(section.getKey()).append("\n").append(String.join("\n",quotes));
        }
        return out.toString();
    }
}
