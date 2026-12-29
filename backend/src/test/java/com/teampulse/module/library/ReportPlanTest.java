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
    @Test void wordOutline() throws Exception {
        var bytes=ReportWriter.render("# 示例\n## 项目范围\n正文\n## 引用原文\n依据");
        try(var doc=new XWPFDocument(new java.io.ByteArrayInputStream(bytes))){
            assertEquals("Heading1",doc.getParagraphs().get(1).getStyle());
            assertTrue(doc.getParagraphs().get(3).isPageBreak());
        }
    }
}
