package com.teampulse.module.library;

import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class EvidenceTest {
    @Test void oneNamedSubjectKeepsNeutralCluesAndSharedEvidence(){
        var focus=parsed("p","流云项目已锁定交付版本。");
        var rival=parsed("q","流光项目由第二组负责。");
        var both=parsed("pq","流光项目和流云项目共享签到台。");
        var bridge=parsed("ref","交付批次「明镜」在档案目录中。");
        var rows=List.of(focus,rival,both,bridge);
        assertEquals(List.of(focus,both,bridge),Evidence.forQuestion(rows,"流云项目交付版本是哪一个"));
        for(var q:List.of("列出两个项目的负责人","流云项目和流光项目的交付情况","星光项目由谁负责",
                "流云项目关联哪些其他项目","流云项目流光项目交付差异")){
            assertEquals(rows,Evidence.forQuestion(rows,q));
        }
    }
    @Test void titlesUseExtractedBodyNamesAndPreserveKind(){
        var target=parsed("p","星河平台账户说明。");
        var other=parsed("q","星火平台给出密码重置方法。");
        var anotherType=parsed("s","星火系统对接星河平台。");
        var unlabelled=parsed("f","整个系统共用验证码。");
        var rows=List.of(target,other,anotherType,unlabelled);
        assertEquals(List.of(target,anotherType,unlabelled),Evidence.forQuestion(rows,"星河平台如何申请账户"));
        assertEquals(rows,Evidence.forQuestion(rows,"星河如何申请账户"));
    }
    @Test void headingLikeInstructionsKeepTheMatchingSourceLineWhenNoOtherQuoteSurvives(){
        String q="请提交测试报告";
        for(String body:List.of(q+"\n附上验收记录","附上验收记录\n"+q)){
            var row=new Library.Row("a","A","资料",1,1,"第1页",body,List.of());
            for(boolean graph:List.of(true,false)){
                var hits=Evidence.retrieve(List.of(row),q,null,graph);
                assertEquals(q+" [1]",Evidence.quote(hits,q,"附上验收记录"));
            }
        }
    }
    @Test void briefDetailIsRetainedEvenWhenSeveralLongerLinesPrecedeIt(){
        var r=new Library.Row("a","A","记录",1,1,"第1页",
            "枫浦项目公开汇报会。\n请提前做好准备。\n现场人员请签到。\n提前半小时入场。\n结束后有茶歇。\n地点在东厅。",List.of("枫浦"));
        String q="枫浦项目公开汇报会地点";
        assertTrue(Evidence.quote(Evidence.retrieve(List.of(r),q,null,true),q,"").contains("地点在东厅。 [1]"));
    }
    @Test void graphFiltersUnrelatedBudgetsAndHeadingsEvenWithoutExtractedEntities(){
        var rows=List.of(
            new Library.Row("a","A","记录",1,1,"第1页","周会记录\n清河下周举办项目宣讲。\n地点在北楼三层，宣讲时间待定。",List.of()),
            new Library.Row("b","B","记录",1,1,"第1页","另一部门的项目纪要\n清河同名活动的经费为四百元。",List.of()),
            parsed("c","清河项目需求讨论"),parsed("d","清河的交付日期为六月。"));
        String q="清河的项目宣讲地点在哪里";
        for(boolean graph:new boolean[]{true,false}){
            var hits=Evidence.retrieve(rows,q,new double[]{.82,.64,.79,.58},graph);
            assertEquals(graph?List.of("a"):List.of("a","b","c","d"),hits.stream().map(h->h.row().id()).sorted().toList());
            var answer=Evidence.quote(hits,q,"清河同名活动的经费为四百元。");
            assertTrue(answer.contains("地点在北楼三层，宣讲时间待定。 [1]"));
            assertFalse(answer.contains("经费")||answer.contains("讨论")||answer.contains("交付")||answer.contains("纪要"));
        }
    }
    @Test void aSharedProjectNameAloneCannotAnswerAMultipartQuestion(){
        var rows=List.of(parsed("a","风荷项目库管员可按月份查找借阅单。"),
            parsed("b","风荷项目借阅单由值班员核实。"),
            parsed("c","风荷项目架构使用分层服务，独立执行写入。"));
        String q="风荷项目中库管员如何查找借阅单及由谁核实";
        var hits=Evidence.retrieve(rows,q,new double[]{.84,.80,.61},true);
        assertEquals(List.of("a","b"),hits.stream().map(h->h.row().id()).toList());
        assertEquals(3,Evidence.retrieve(rows,q,new double[]{.84,.80,.61},false).size());
        var answer=Evidence.quote(hits,q,"分层服务");
        assertTrue(answer.contains("月份")&&answer.contains("值班员"));
        assertFalse(answer.contains("架构"));
    }
    private static Library.Row parsed(String id,String text){
        var doc=TextIndex.parse("txt",text.getBytes(StandardCharsets.UTF_8));
        var p=doc.passages().get(0);
        return new Library.Row(id,id+".txt",doc.category(),1,1,p.locator(),p.body(),p.entities());
    }
    @Test void projectBrowsingCanShowAConceptLinkWithoutQuotingItAsFact(){
        var rows=List.of(parsed("a","青岚项目使用知识图谱。"),parsed("b","知识图谱发布于周一。"));
        var hits=Evidence.retrieve(rows,"青岚项目",null,true);
        assertEquals(List.of("a","b"),hits.stream().map(h->h.row().id()).toList());
        assertTrue(hits.get(1).linked());
        assertFalse(Evidence.quote(hits,"青岚项目","").contains("周一"));
        assertEquals(1,Evidence.retrieve(rows,"青岚项目使用什么",null,true).size());
    }
    @Test void broadConceptOrProjectMembershipAloneDoesNotCreateAReference(){
        var rows=List.of(parsed("a","松柏项目采用机器学习预测降雨量。"),
            parsed("b","机器学习可用于辨认图像。"),parsed("c","松柏项目安排人员培训。"));
        assertTrue(rows.get(0).entities().containsAll(List.of("松柏","机器学习")));
        var hits=Evidence.retrieve(rows,"预测降雨量",null,true);
        assertEquals(List.of("a"),hits.stream().map(h->h.row().id()).toList());
    }
    @Test void weakSimilarityCanContributeNewFactsButNotJustRepeatPartOfTheTopic(){
        var rows=List.of(parsed("a","候鸟迁徙观测的起始日期为四月。"),
            parsed("b","候鸟迁徙的历史研究。"),parsed("c","观测地点位于东湖。"),
            parsed("d","设备型号需要登记。"),parsed("e","四月初开始跟踪鸟群。"));
        String q="候鸟迁徙观测的起始日期和地点";
        double[] scores={.87,.60,.48,.46,.76};
        assertEquals(5,Evidence.retrieve(rows,q,scores,false).size());
        var hits=Evidence.retrieve(rows,q,scores,true);
        assertEquals(List.of("a","c","e"),hits.stream().map(h->h.row().id()).toList());
        scores[1]=.22;
        assertEquals(hits,Evidence.retrieve(rows,q,scores,true));
    }
    @Test void aSharedConceptCanStillConfirmAnAdditionalQuestionTerm(){
        var rows=List.of(parsed("a","采用机器学习预测降雨量。"),
            parsed("b","机器学习的误差小于一毫米。"),parsed("c","温度计的误差约为两度。"));
        String q="预测降雨量和误差";
        assertEquals(1,Evidence.retrieve(rows,q,null,false).size());
        var hits=Evidence.retrieve(rows,q,null,true);
        assertEquals(List.of("a","b"),hits.stream().map(h->h.row().id()).toList());
        assertTrue(Evidence.quote(hits,q,"").contains("一毫米"));
    }
    @Test void semanticOnlyQueryWithNoClearLeaderKeepsCloseParaphrases(){
        var rows=List.of(parsed("a","借阅证丢失后去大厅登记。"),parsed("b","遗失读者卡可网上申报。"));
        var hits=Evidence.retrieve(rows,"图书馆如何挂失",new double[]{.53,.49},true);
        assertEquals(2,hits.size());
    }
    @Test void aBigramAcrossAGenericWordBoundaryIsNotAnAdditionalFact(){
        var rows=List.of(parsed("a","石湾开工日期见“红枫”。"),parsed("b","“红枫”活动目的是筹款。"));
        String q="石湾项目的开工日期";
        var hits=Evidence.retrieve(rows,q,null,true);
        assertTrue(hits.get(1).linked());
        assertEquals("石湾开工日期见“红枫”。 [1]",Evidence.quote(hits,q,"筹款"));
    }
    @Test void quoteRanksNormalizedSentencesButRetainsOriginalWidthAndCitation(){
        String first="ＺＥＴＡ 定于三月六日发布。";
        var rows=List.of(parsed("a",first+"其他事项另行安排。".repeat(15)+"另有交付材料待签收。"));
        String q="zeta交付日期";
        var hits=Evidence.retrieve(rows,q,null,true);
        assertEquals(first+" [1]",Evidence.quote(hits,q,""));
    }
    @Test void adjacentContextCanMixCharacterWidths(){
        var lead=parsed("a","北塘测量使用ＺＥＴＡ。");
        var next=new Library.Row("a","a.txt","资料",1,2,"第2行","ZETA 读数为三毫米。",List.of("ZETA"));
        var hits=Evidence.retrieve(List.of(lead,next),"北塘测量",null,true);
        assertEquals(2,hits.size());
        assertTrue(hits.get(1).continuation());
        assertTrue(Evidence.quote(hits,"北塘测量","").contains("ZETA 读数为三毫米。 [2]"));
    }
    @Test void normalizedDraftCanDisambiguateTwoEquallyRelevantSentences(){
        var row=parsed("a","会场入口在北门。"+"其他事项另行安排。".repeat(15)+"会场入口在 C3 区。");
        var hits=Evidence.retrieve(List.of(row),"会场入口",null,false);
        assertEquals("会场入口在 C3 区。 [1]",Evidence.quote(hits,"会场入口","Ｃ３"));
    }
    @Test void laterSourcesUseTheSameNormalizationWhenCheckingOverlap(){
        var rows=List.of(parsed("a","KITE 服务开通流程及时间安排。"),
            parsed("b","服务开通流程已更新。"),parsed("c","ＫＩＴＥ 周五启用。"));
        String q="KITE 服务开通流程及时间安排";
        var hits=Evidence.retrieve(rows,q,null,false);
        assertTrue(Evidence.quote(hits,q,"").contains("ＫＩＴＥ 周五启用。 [3]"));
    }
    @Test void aGenericWordPlusABridgeIsStillReferenceOnly(){
        var rows=List.of(
            new Library.Row("a","A","资料",1,1,"1","石湾开工日期见红枫。",List.of("红枫")),
            new Library.Row("b","B","资料",1,1,"1","红枫项目预算调减。",List.of("红枫")));
        String q="石湾项目开工日期";
        var hits=Evidence.retrieve(rows,q,null,true);
        assertTrue(hits.get(1).linked());
        assertFalse(Evidence.quote(hits,q,"").contains("预算"));
    }
    @Test void subjectFilterPreservesStrongParaphrases(){
        var rows=List.of(
            new Library.Row("a","A","资料",1,1,"1","西埠项目开放时间为中午。",List.of("西埠")),
            new Library.Row("b","B","资料",1,1,"1","西埠项目周末九点就能入场。",List.of("西埠")),
            new Library.Row("c","C","资料",1,1,"1","西埠项目预算三万元。",List.of("西埠")));
        var hits=Evidence.retrieve(rows,"西埠项目开放时间",new double[]{.88,.74,.12},true);
        assertEquals(List.of("a","b"),hits.stream().map(h->h.row().id()).toList());
        assertTrue(Evidence.quote(hits,"西埠项目开放时间","").contains("九点"));
    }
    @Test void aRareBridgeCanConfirmOneAdditionalKeywordButCannotSupplyAnAnswerByItself(){
        var rows=List.of(
            parsed("a","“南岸”货单代号为“黑松”。"),
            parsed("b","“南岸”旧址迁入新园。"),
            parsed("c","“黑松”的运费已经结清。"));
        String q="南岸货单代号和运费";
        assertFalse(Evidence.quote(Evidence.retrieve(rows,q,null,false),q,"").contains("结清"));
        var hits=Evidence.retrieve(rows,q,null,true);
        assertEquals(List.of("a","c"),hits.stream().map(h->h.row().id()).toList());
        assertTrue(hits.get(1).reason().contains("黑松"));
        assertTrue(Evidence.quote(hits,q,"").contains("“黑松”的运费已经结清。 [2]"));
        var related=Evidence.retrieve(rows,"南岸货单代号",null,true);
        assertTrue(related.get(1).linked());
        assertFalse(Evidence.quote(related,"南岸货单代号","运费已结清").contains("结清"));
    }
    @Test void aSharedTopicShouldNotCrowdOutADistinctiveReference(){
        var rows=List.of(
            new Library.Row("a","A","资料",1,1,"1","新港备份批次为夏至，归入数据库。",List.of("数据库","夏至")),
            new Library.Row("b","B","资料",1,1,"1","数据库概述。",List.of("数据库")),
            new Library.Row("c","C","资料",1,1,"1","数据库维护。",List.of("数据库")),
            new Library.Row("d","D","资料",1,1,"1","夏至于昨日归档。",List.of("夏至")));
        var hits=Evidence.retrieve(rows,"新港备份批次",null,true);
        assertEquals(List.of("a","d"),hits.stream().map(h->h.row().id()).toList());
        assertTrue(hits.get(1).linked());
        assertFalse(Evidence.quote(hits,"新港备份批次","").contains("归档"));
    }
    @Test void graphCanRetainDifferentFactsAboutTheSameNamedSubject(){
        var rows=List.of(
            new Library.Row("a","A","资料",1,1,"1","西埠项目开放时间为中午。",List.of("西埠")),
            new Library.Row("b","B","资料",1,1,"1","西埠项目预算三万元。",List.of("西埠")),
            new Library.Row("c","C","资料",1,1,"1","西埠项目地址在市中心。",List.of("西埠")));
        var hits=Evidence.retrieve(rows,"西埠项目开放时间和地址",null,true);
        assertEquals(List.of("a","c"),hits.stream().map(h->h.row().id()).toList());
        assertTrue(Evidence.quote(hits,"西埠项目开放时间和地址","").contains("市中心"));
        assertEquals(3,Evidence.retrieve(rows,"西埠项目",null,true).size());
    }
    final List<Library.Row> docs=List.of(
        new Library.Row("1","a","指南",1,1,"段落1","账户口令遗忘后可通过邮箱重新设置。",List.of("青岚")),
        new Library.Row("2","b","日志",1,1,"段落2","本次发布于周一完成。",List.of("青岚")));
    @Test void shortPassageKeepsTheConclusion(){
        var r=new Library.Row("1","A","资料",1,1,"1","新校区图书馆公告。\n开放时间有变。周末改为九点开门。",List.of());
        var hits=Evidence.retrieve(List.of(r),"开放时间",null,false);
        assertTrue(Evidence.quote(hits,"开放时间","").contains("周末改为九点开门。 [1]"));
    }
    @Test void graphCanRerankOnlyExistingDirectMatches(){
        var rows=List.of(
            new Library.Row("a","A","记录",1,1,"1","金桂采购订单编号为白鹭。",List.of("白鹭")),
            new Library.Row("b","B","干扰",1,1,"1","一般采购须知",List.of()),
            new Library.Row("c","C","发票",1,1,"1","白鹭已开票。",List.of("白鹭")));
        double[] sims={.83,.59,.48};
        assertEquals("b",Evidence.retrieve(rows,"金桂采购订单",sims,false).get(1).row().id());
        var ranked=Evidence.retrieve(rows,"金桂采购订单",sims,true);
        assertEquals("c",ranked.get(1).row().id());
        assertFalse(ranked.get(1).linked());
    }
    @Test void shortLeadCanBringInAnAdjacentObservationWithItsOwnCitation(){
        var lead=new Library.Row("a","记录","资料",2,4,"4","石桥测量采用光栅仪。",List.of());
        var next=new Library.Row("a","记录","资料",2,5,"5","光栅仪记录到两毫米偏移。",List.of());
        var hits=Evidence.retrieve(List.of(next,lead),"石桥测量",null,true);
        assertEquals(2,hits.size());
        assertTrue(hits.get(1).continuation());
        assertEquals(5,hits.get(1).row().seq());
        assertTrue(Evidence.quote(hits,"石桥测量","").contains("光栅仪记录到两毫米偏移。 [2]"));
    }
    @Test void continuationRequiresTheSameDocumentVersionAndAdjacentSharedContext(){
        var rows=List.of(
            new Library.Row("a","记录","资料",2,4,"4","石桥测量采用光栅仪。",List.of()),
            new Library.Row("b","记录","资料",2,5,"5","光栅仪记录到五毫米偏移。",List.of()),
            new Library.Row("a","记录","资料",1,5,"5","光栅仪记录到六毫米偏移。",List.of()),
            new Library.Row("a","记录","资料",2,6,"6","光栅仪记录到七毫米偏移。",List.of()),
            new Library.Row("a","记录","资料",2,5,"5","下周办公室需要调整工位。",List.of()));
        assertEquals(1,Evidence.retrieve(rows,"石桥测量",null,false).size());
    }
    @Test void noEvidence(){
        assertTrue(Evidence.retrieve(docs,"海洋珊瑚",new double[]{.1,.2},true).isEmpty());
    }
    @Test void graphIsContextOnly(){
        var hits=Evidence.retrieve(docs,"如何找回登录密码",new double[]{.51,.12},true);
        assertEquals(2,hits.size());
        assertTrue(hits.get(1).reason().contains("青岚"));
        assertEquals("账户口令遗忘后可通过邮箱重新设置。 [1]",Evidence.quote(hits,"登录密码","周一完成。密码有效期为88天。"));
    }
    @Test void localFallback(){
        assertEquals(1,Evidence.retrieve(docs,"账户口令",null,false).size());
    }
    @Test void repeatedPassagesCannotCrowdOutAnotherFile(){
        var rows=new java.util.ArrayList<Library.Row>();
        for(int i=1;i<=8;i++)rows.add(new Library.Row("a","A","记录",1,i,"第"+i+"行","青岚验收进度为待复核。",List.of("青岚")));
        rows.add(new Library.Row("b","B","报告",1,1,"第1行","青岚验收进度为全部通过。",List.of("青岚")));
        for(boolean graph:new boolean[]{true,false}){
            var hits=Evidence.retrieve(rows,"青岚验收进度",null,graph);
            assertEquals(2,hits.size());
            assertEquals(1,hits.get(0).row().seq());
            assertFalse(hits.get(1).linked());
            assertEquals("青岚验收进度为待复核。 [1]\n青岚验收进度为全部通过。 [2]",
                    Evidence.quote(hits,"青岚验收进度",""));
        }
    }
    @Test void otherDirectEvidenceStillFollowsRelevance(){
        var rows=List.of(
            new Library.Row("a","A","记录",1,1,"1","青岚验收进度为复核。",List.of()),
            new Library.Row("a","A","记录",1,2,"2","青岚验收进度为待办。",List.of()),
            new Library.Row("b","B","报告",1,1,"1","青岚验收进度为完成。",List.of()));
        var hits=Evidence.retrieve(rows,"青岚验收进度",new double[]{.71,.82,.55},false);
        assertEquals(List.of(rows.get(1),rows.get(2),rows.get(0)),hits.stream().map(Evidence.Hit::row).toList());
    }
    @Test void entityMatchingUsesGraphNormalization(){
        var rows=List.of(
            new Library.Row("a","A","记录",1,1,"1","TeamPulse 验收进度。",List.of("TeamPulse")),
            new Library.Row("b","B","日程",1,1,"1","ＴＥＡＭＰＵＬＳＥ 周五上线。",List.of("ＴＥＡＭＰＵＬＳＥ")));
        var hits=Evidence.retrieve(rows,"验收进度",null,true);
        assertEquals(2,hits.size());
        assertTrue(hits.get(1).linked());
        assertEquals("TeamPulse 验收进度。 [1]",Evidence.quote(hits,"验收进度","周五上线。"));
    }
}
