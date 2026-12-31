package com.teampulse.module.library;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import static com.teampulse.module.library.Library.Row;

/**
 * 单一事实问题需要同时找到对象、字段和值。仅匹配主题的相邻段落不能证明人数、编号等事实。
 * 只在已授权的原文行内提取候选，正常检索负责排序，模型草稿不能修改引文。
 */
final class DirectFact {
    private static final Pattern SPACE = Pattern.compile("[\\s“”「」\\[\\]《》\"]+");
    private static final Pattern BULLET = Pattern.compile("^[*•#-]+");
    private static final Pattern BREAK = Pattern.compile("(?<=[。！？?!])|[；;，]|(?<!\\d),|,(?!\\d)|\\R");
    private static final Pattern END = Pattern.compile("[。.!]+$");
    private static final Pattern OPENING = Pattern.compile("^(?:请问|请告诉我|请查一下|帮我查一下)[,、:]?");
    private static final Pattern TAIL = Pattern.compile(
        "(?:是多少人|是什么|是多少|是哪个|为多少|是谁|在哪里|在哪儿|在哪|是哪里|是那里|共几人|有几人|多少人|多少|几人|是(?=\\?)|\\?)\\??$");
    private static final Pattern QUANTITY = Pattern.compile(
        "^([\\p{L}\\p{N}_-]{2,42}?)了?多少(份|项|个|篇|本|条|组|次)([\\p{L}\\p{N}]{1,20})\\??$");
    private static final String ATTENDING = "(?:参会|到会|出席|参加|到场)";
    private static final Pattern HEADCOUNT = Pattern.compile(
        "^([\\p{L}\\p{N}_-]{1,48}?)(?:一共|共有|总共|有|共)?(?:多少|几)人"+ATTENDING+"\\??$");
    private static final Pattern FIELD = Pattern.compile(
        "^([\\p{L}\\p{N}_.-]{0,56}?)(?:的)?("+ATTENDING+"人数|负责人|联系人|主持人|经办人|记录人|"
        +"复核编号|验收编号|归档编号|关联编号|文件编号|编号|序列号|流水号|单号|追踪码|会议地点|地点|地址|会场|费用|金额|价格|单价)$");
    private static final Pattern MULTIPLE = Pattern.compile("和|与|及|还有|分别|或|的|同时");
    // 单位名称也可能以“未”开头，例如“未央大厦”，只过滤明确表示缺失的词组。
    private static final String WITHDRAWN = "(?:作废|失效|过期|撤销|废止|取消|无效|撤回|不再有效|不再适用|待核实|未生效|改为|变更为|废弃|停用)";
    private static final Pattern INVALID_END = Pattern.compile("(?:[(]?已(?:经)?)"+WITHDRAWN+"[)]?$|[(]"+WITHDRAWN+"[)]$");
    private static final Pattern INVALID = Pattern.compile(
        "^(?:但|不过|现)?(?:该编号|本编号|此编号|该号码|此记录|此项|该信息|上述编号|原编号)?(?:现已|已|已经|现)?"
        +WITHDRAWN);
    private static final Pattern MISSING = Pattern.compile(
        "^(?:目前|仍|暂时)?(?:尚未|还没|暂未|未(?:定|知|确定|提供|指定|分配|公布|设置|填写|安排|明确|记录|发现|确认|给出|决定)|"
        +"另行(?:通知|发布|安排|指定)|何时|何人|无(?:法|记录|资料|信息|数据)|待(?:定|确认|补|审核|通知|指定|安排)|"
        +"暂不|未知|不详|暂无|不确定|没有|未定|不明|已作废|已撤销|哪里|什么|哪个|谁)|^(?:无|待|n/?a|tbd|null|unknown)$");
    private static final Pattern AFTER_TOPIC = Pattern.compile("^(?:$|[：:]|的|已|由|正在|现已|完成|开始|通过|共有|于|在|包含|召开|进入|采用|使用)");
    private static final String EVENT_LINK = "(?:的|:|(?:今天|明天|本周|下周|本月|下月)?(?:计划|定于|预计|将|已|正在)?"
        +"(?:安排|举办|举行|召开|筹备|开展|组织))?";
    private static final String LINK = "(?:为|是|[:=])[:=]?";
    private static final String COUNT = "(?:[0-9]{1,12}|[0-9]{1,3}(?:,[0-9]{3}){1,3}|[零〇一二两三四五六七八九十百千万亿]{1,18})";
    private static final String CODE = "(?:[\\p{L}\\p{N}][\\p{L}\\p{N}._/\\-]{0,58}|[\\p{IsHan}]{1,8}〔[0-9]{4}〕[0-9]+号)";
    private static final Set<String> PEOPLE = Set.of("负责人","联系人","主持人","经办人","记录人");
    private static final Set<String> PLACES = Set.of("地点","会议地点","地址","会场");
    private static final Set<String> COSTS = Set.of("费用","金额","价格","单价");
    private static final Set<String> TYPES = Set.of("课程","项目","会议","活动","系统","设备","文件","订单");
    private static final int LIMIT = 4;

    private final Map<Row,List<String>> matches = new LinkedHashMap<>();
    private final Set<Row> adjacent = new HashSet<>();

    private DirectFact(Rule rule,List<Row> rows) {
        // PDF 可能把几行保存在一页，TXT 与 Word 则按行或段落保存。
        // 相同的内容采用相同的证据边界，且绝不能跨文档、跨版本或跳过段落借用主题。
        for (int index=0; index<rows.size(); index++) {
            var row=rows.get(index);
            String before=neighbour(rows,index,-1);
            String after=neighbour(rows,index,1);
            var parts = rule.extract(row,before,after,adjacent);
            if (!parts.isEmpty()) matches.put(row,parts);
        }
    }

    private static String neighbour(List<Row> rows,int index,int delta) {
        int other=index+delta;
        if (other<0 || other>=rows.size()) return "";
        var current=rows.get(index);
        var candidate=rows.get(other);
        if (!current.id().equals(candidate.id()) || current.revision()!=candidate.revision()
                || current.seq()+delta!=candidate.seq()) return "";
        String[] clauses=clauses(candidate.body());
        if (clauses.length==0) return "";
        return normalize(clauses[delta<0?clauses.length-1:0]);
    }

    private static String[] clauses(String body) {
        // 换行与句号经常连续出现，中间空串不能隔断作废说明。
        return Arrays.stream(BREAK.split(body)).filter(s -> !s.isBlank()).toArray(String[]::new);
    }

    // 只折叠匹配键。界面展示和模型选句始终回到未经归一化的原始文本。
    private static String key(String text) {
        return SPACE.matcher(Evidence.entityKey(text)).replaceAll("");
    }

    private static String normalize(String clause) {
        return END.matcher(BULLET.matcher(key(clause)).replaceFirst("")).replaceFirst("");
    }

    static DirectFact find(String query,List<Row> rows) {
        String q = OPENING.matcher(key(query)).replaceFirst("");
        Rule rule = parse(q);
        return rule == null ? null : new DirectFact(rule,rows);
    }

    private static Rule parse(String q) {
        var quantity = QUANTITY.matcher(q);
        if (quantity.matches() && !MULTIPLE.matcher(quantity.group(3)).find()) {
            // 单位与宾语均须吻合，不能把“抽查了几份”替代“归档了几份”。
            return new Rule(quantity.group(1),"了?("+COUNT+")"+Pattern.quote(quantity.group(2)+quantity.group(3)));
        }
        var people = HEADCOUNT.matcher(q);
        if (people.matches()) return headcount(people.group(1));
        var end = TAIL.matcher(q);
        if (!end.find()) return null;
        String stem=q.substring(0,end.start());
        var field = FIELD.matcher(stem);
        if (!field.matches()) return null;
        String subject=field.group(1), label=field.group(2);
        boolean money=COSTS.contains(label);
        int split=stem.indexOf('的');
        if (split>=0) {
            // 带限定词的编号要与原字段完全相同，不能用验收编号回答复核编号。
            String requested=stem.substring(split+1);
            if (MULTIPLE.matcher(requested).find()) return null;
            if (PLACES.contains(label) && requested.length()>label.length()) {
                // 场地问题可能同时限定项目和活动。忽略其中任何一个都会把其他项目或其他活动的地点混进来。
                String activity=requested.substring(0,requested.length()-label.length());
                return Rule.venue(stem.substring(0,split),activity,placePredicate(label));
            }
            if (money || requested.endsWith("编号") || requested.endsWith("单号") || PEOPLE.contains(label)) {
                subject=stem.substring(0,split);
                label=requested;
            }
        }
        // 多问题及开放式问答需要保留跨文档检索，不能只回答最后一个字段。
        if (subject.contains("的") || subject.endsWith("和") || subject.endsWith("及") || subject.endsWith("与")) return null;
        if (label.endsWith("人数")) return headcount(subject);
        if (money) return new Rule(subject,Pattern.quote(label)+LINK+"((?:￥|¥)?"+COUNT+"(?:\\.[0-9]{1,2})?(?:万元|元|美元)?|免费)");
        if (PEOPLE.contains(field.group(2))) {
            return new Rule(subject,Pattern.quote(label)+LINK+"([\\p{IsHan}a-z·]{2,30})");
        }
        if (PLACES.contains(label)) return new Rule(subject,placePredicate(label));
        return new Rule(subject,Pattern.quote(label)+LINK+"("+CODE+")");
    }

    private static String placePredicate(String label) {
        String where=label.equals("会场")?"会场":"(?:会议)?(?:地点|地址)";
        return where+"(?:在|位于|"+LINK+")([^?。!]{1,72})";
    }

    private static Rule headcount(String subject) {
        return new Rule(subject,"(?:(?:实际)?"+ATTENDING+"人数"+LINK+"(?:共|合计)?("+COUNT+")人?|"
            +"(?:共有|共|有|实到)?("+COUNT+")人"+ATTENDING+")");
    }

    /** 上一句已说明对象时，允许后一句只写字段和值。另一具名对象必须重新核对。 */
    private record Rule(String topic,Pattern full,Pattern bare,Pattern introduction,Pattern detail) {
        Rule(String subject,String predicate) {
            this(subject,Pattern.compile(subjectPattern(subject)+"的?"+predicate),Pattern.compile(predicate),null,null);
        }

        static Rule venue(String subject,String activity,String place) {
            String title=subjectPattern(subject)+EVENT_LINK+Pattern.quote(activity);
            String suffix="的?"+place;
            // 同一句给出会场，或紧接着上一句的明确活动名称。不能让时间词充当主体通配符。
            return new Rule(subject,Pattern.compile(title+suffix),Pattern.compile(Pattern.quote(activity)+suffix),
                Pattern.compile(title),Pattern.compile(place));
        }

        private static String subjectPattern(String subject) {
            // 允许用“课程”指代已选资料中的某门课程，具名对象仍须精确匹配，避免同名污染。
            String title=(subject.isEmpty() || TYPES.contains(subject))?"[\\p{L}\\p{N}_-]{0,50}":"";
            return title+Pattern.quote(subject);
        }

        private boolean refersToTopic(String previous) {
            // “北辰二期”的记录不能仅因前两个字相同就被归给“北辰”。
            return !topic.isEmpty() && previous.startsWith(topic)
                && AFTER_TOPIC.matcher(previous.substring(topic.length())).find();
        }

        List<String> extract(Row row,String before,String after,Set<Row> adjacent) {
            String[] clauses=clauses(row.body());
            var result=new ArrayList<String>();
            String previous=before;
            boolean first=true;
            for (int i=0;i<clauses.length;i++) {
                String original=clauses[i].strip();
                if (original.isEmpty()) continue;
                String line=normalize(original);
                var claim=full.matcher(line);
                boolean found=claim.matches();
                boolean contextual=!found && first;
                if (!found && refersToTopic(previous)) {
                    claim=bare.matcher(line);
                    found=claim.matches();
                }
                if (!found && introduction!=null && introduction.matcher(previous).matches()) {
                    claim=detail.matcher(line);
                    found=claim.matches();
                }
                previous=line;
                first=false;
                if (!found) continue;
                // 否定、占位及紧接的作废说明都不能作为现行值引用。
                String value=claim.group(1)==null?claim.group(2):claim.group(1);
                if (MISSING.matcher(value).find() || INVALID.matcher(value).find() || INVALID_END.matcher(value).find()) continue;
                String following=i+1<clauses.length?normalize(clauses[i+1]):after;
                if (INVALID.matcher(following).find()) continue;
                if (contextual) adjacent.add(row);
                if (!result.contains(original)) result.add(original);
            }
            return result;
        }
    }

    List<Row> candidates() {
        return List.copyOf(matches.keySet());
    }

    List<Evidence.Hit> direct(List<Evidence.Hit> hits) {
        // 仅图谱关联的片段不能充当直接证据。裁剪后再生成引用编号，避免错位。
        return hits.stream().filter(hit -> !hit.linked() && matches.containsKey(hit.row())).limit(LIMIT)
            .map(hit -> !adjacent.contains(hit.row())?hit:new Evidence.Hit(hit.row(),
                hit.reason().isEmpty()?"对象见同版前一段":hit.reason()+" · 对象见同版前一段",
                hit.score(),false,hit.continuation(),hit.similarity())).toList();
    }

    String quote(List<Row> selected,String draft) {
        record Citation(int index,String text,int relevance) {}
        var result=new ArrayList<Citation>();
        var suggestions=Synthesis.terms(key(draft));
        for (int i=0;i<selected.size();i++) {
            for (String original : matches.get(selected.get(i))) {
                var terms=Synthesis.terms(key(original));
                terms.retainAll(suggestions);
                result.add(new Citation(i+1,original,terms.size()));
            }
        }
        // 草稿只调整原文顺序，不能删除不同来源的冲突值，也不能生成新编号。
        result.sort(Comparator.comparingInt(Citation::relevance).reversed());
        return String.join("\n",result.stream().map(c->c.text()+" ["+c.index()+"]").toList());
    }
}
