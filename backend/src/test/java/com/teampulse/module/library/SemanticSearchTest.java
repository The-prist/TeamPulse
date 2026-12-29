package com.teampulse.module.library;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class SemanticSearchTest {
    static Library.Row row(String id,int seq,String text) {
        return new Library.Row(id,id+".txt","资料",3,seq,"第"+seq+"行",text,List.of());
    }

    @Test void reusedSentenceMapsToBothOriginalPassages() {
        String key="账户口令遗忘后可通过邮箱重新设置。";
        var mixed=row("first",5,"会议纪要。"+key+"下周继续验收。");
        var single=row("second",1,key);
        var list=List.of(mixed,single,row("other",2,"周末图书馆闭馆时间调整。"));
        var batch=SemanticSearch.batch(list);
        assertEquals(List.of(mixed.body(),key,list.get(2).body()),batch.passages());
        var scores=batch.collapse(new double[]{.36,.475,.401});
        assertArrayEquals(new double[]{.475,.475,.401},scores);
        var matches=SemanticSearch.matches(list,scores);
        assertEquals(2,matches.size());
        assertEquals("第5行",matches.get(0).locator());
        assertEquals(mixed.body(),matches.get(0).excerpt());
        assertEquals("second",matches.get(1).id());
    }

    @Test void fullRowsPrecedeLimitedExtrasAndInvalidScoresCannotCreateHits() {
        var rows=new ArrayList<Library.Row>();
        for(int i=0;i<511;i++)rows.add(row("t",i,"第"+i+"次会议通过交付验收方案。请大家参加下一次会议。"));
        var batch=SemanticSearch.batch(rows);
        assertEquals(512,batch.passages().size());
        for(int i=0;i<rows.size();i++)assertEquals(rows.get(i).body(),batch.passages().get(i));
        assertThrows(IllegalArgumentException.class,()->batch.collapse(new double[]{.91}));
        double[] scores=new double[512];
        scores[510]=.49;
        scores[511]=.67;
        scores[509]=Double.NaN;
        assertEquals(.67,batch.collapse(scores)[0]);
        assertEquals(.49,batch.collapse(scores)[510]);
        assertEquals(0,batch.collapse(scores)[509]);
        rows.add(row("b",0,"另一份独立文档。"));
        assertEquals(512,SemanticSearch.batch(rows).passages().size());
    }

    @Test void strongMatchSuppressesWeakCandidatesButKeepsParaphrases() {
        var rows=List.of(row("a",1,"主文"),row("b",1,"近义"),row("c",1,"无关"));
        var matches=SemanticSearch.matches(rows,new double[]{.94,.57,.45});
        assertEquals(List.of("a","b"),matches.stream().map(SemanticSearch.Match::id).toList());
        assertTrue(SemanticSearch.matches(rows,new double[]{.40,Double.NaN,.41}).isEmpty());
    }

    @Test void summaryPreservesDistinctEvidenceAndCitationOrder() {
        var rows=List.of(row("a",1,"参会人员和会议日期将在下周统一通知。"),
            row("a",2,"需要在周一提交。"),row("a",3,"请查收附件。"),row("a",4,"请查收附件。"),
            row("b",1,"第二份材料。"));
        String summary=Synthesis.outline(rows,3);
        assertTrue(summary.contains("[2] 需要在周一提交。"));
        assertTrue(summary.contains("[3] 请查收附件。"));
        assertFalse(summary.contains("[4]"));
        assertTrue(summary.contains("[5] 第二份材料。"));
        assertFalse(Synthesis.outline(rows).contains("[2]"));
    }
}
