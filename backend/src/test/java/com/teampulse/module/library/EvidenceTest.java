package com.teampulse.module.library;

import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class EvidenceTest {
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
