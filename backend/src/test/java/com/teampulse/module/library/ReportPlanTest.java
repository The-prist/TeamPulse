package com.teampulse.module.library;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import com.teampulse.common.exception.BizException;
import static org.junit.jupiter.api.Assertions.*;

class ReportPlanTest {
    final List<Library.Row> rows=List.of(
        new Library.Row("a","A","笔记",1,1,"1","概念与原理。",List.of("数据库")),
        new Library.Row("b","B","记录",2,2,"2","实验测试完成。",List.of("数据库")));
    @Test void scopeChecksVersion(){
        assertThrows(BizException.class,()->ReportPlan.scope(rows,List.of(
            new ReportPlan.Anchor("a",1,1),new ReportPlan.Anchor("b",1,2))));
        assertEquals(rows,ReportPlan.scope(rows,List.of(
            new ReportPlan.Anchor("a",1,1),new ReportPlan.Anchor("b",2,2))));
    }
    @Test void layoutAndReferences(){
        var course=ReportPlan.sections(rows,"课程结课报告");
        assertTrue(course.contains("数据库 · 2 份资料 [1] [2]"));
        assertTrue(course.contains("实践与应用"));
        assertFalse(course.contains("学习反思"));
        assertTrue(ReportPlan.sections(rows,"项目验收报告").contains("测试与复核"));
        assertEquals(rows.get(1),ReportPlan.select(rows,1,"测试","专题报告").get(0));
    }
    @Test void commonTopicsMatchGraphIdentityAndCountEachFileOnce(){
        var variants=List.of(
            new Library.Row("a","A","设计",1,1,"1","TeamPulse 项目。",List.of("TeamPulse","TEAMPULSE")),
            new Library.Row("a","A","设计",1,2,"2","teampulse 计划。",List.of("teampulse")),
            new Library.Row("b","B","报告",1,1,"1","ＴＥＡＭＰＵＬＳＥ 样例。",List.of(" ＴＥＡＭＰＵＬＳＥ ")));
        var report=ReportPlan.sections(variants,"专题报告");
        assertTrue(report.contains("TeamPulse · 2 份资料 [1] [3]"),report);
        assertEquals(1,report.lines().filter(line->line.contains("份资料")).count());
    }
    @Test void wordOutline() throws Exception {
        var bytes=ReportWriter.render("# 示例\n## 项目范围\n正文\n## 引用原文\n依据");
        try(var doc=new XWPFDocument(new java.io.ByteArrayInputStream(bytes))){
            assertEquals("Heading1",doc.getParagraphs().get(1).getStyle());
            assertTrue(doc.getParagraphs().get(3).isPageBreak());
        }
    }
    @Test void wordKeepsShortCitationsTogetherAndAllowsLongEvidenceToFlow() throws Exception {
        String shortItem="[10] 原始资料.txt v1 · 第2行  交付事项待讨论";
        String longItem="[11] 第二份.txt v1 · 第1行  "+"较长的原文。".repeat(80);
        var bytes=ReportWriter.render("# 示例\n## 摘要\n正文\n## 引用原文\n"+shortItem+"\n"+longItem);
        try(var doc=new XWPFDocument(new java.io.ByteArrayInputStream(bytes))){
            var page=doc.getDocument().getBody().getSectPr();
            assertEquals("11906",page.getPgSz().getW().toString());
            assertEquals("16838",page.getPgSz().getH().toString());
            assertEquals("1134",page.getPgMar().getLeft().toString());
            var paragraphs=doc.getParagraphs();
            assertEquals(List.of("示例","摘要","正文","引用原文",shortItem,longItem),
                paragraphs.stream().map(p->p.getText()).toList());
            for(int i=0;i<paragraphs.size();i++){
                var p=paragraphs.get(i);
                var options=p.getCTP().getPPr();
                assertEquals(i==0||i==1||i==3,options.isSetKeepNext());
                assertEquals(i==0||i==1||i==3||i==4,options.isSetKeepLines());
                assertTrue(options.isSetWidowControl());
                assertEquals(false,options.getSnapToGrid().getVal());
                assertEquals(i>=3?1.2:1.04,p.getSpacingBetween(),0.01);
                assertEquals(i==0?135:i>=3?70:40,p.getSpacingAfter());
                assertEquals(i==3,p.isPageBreak());
            }
            assertEquals("Heading1",paragraphs.get(3).getStyle());
        }
    }
}
