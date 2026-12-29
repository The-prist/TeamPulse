package com.teampulse.module.library;
import com.teampulse.common.exception.BizException;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
class LibraryTest {
    @Test void wordRoundTrip() throws Exception {
        byte[] bytes=ReportWriter.render("# 文档分析\n## 原文依据\n交付编号 TP-36，见附件。");
        assertTrue(TextIndex.parse("docx",bytes).passages().stream().anyMatch(p->p.body().contains("TP-36")));
        assertThrows(BizException.class,()->ReportWriter.render(" "));
    }
    @Test void chatLimits() {
        assertThrows(BizException.class, () -> Synthesis.chatPrompt(new Synthesis.Chat("  ", null)));
        assertThrows(BizException.class, () -> Synthesis.chatPrompt(new Synthesis.Chat("问".repeat(1001), "")));
        assertThrows(BizException.class, () -> Synthesis.chatPrompt(new Synthesis.Chat("你好", "文".repeat(1601))));
        String prompt = Synthesis.chatPrompt(new Synthesis.Chat("继续", "旧问题"));
        assertTrue(prompt.contains("旧问题") && prompt.endsWith("继续"));
    }
    @Test void input(){
        for(String s:List.of("..","  ","../a","C:\\a","bad\nname","a".repeat(151)))
            assertThrows(BizException.class,()->Library.name(s));
        assertEquals("docx",Library.kind("Report.DOCX"));
        assertThrows(BizException.class,()->TextIndex.parse("txt",new byte[]{(byte)255}));
        assertThrows(BizException.class,()->TextIndex.parse("md"," \n ".getBytes()));
    }
    @Test void segment(){
        var text="字".repeat(449)+"🌙"+"星桥项目需求分析";
        var doc=TextIndex.parse("txt",text.getBytes(StandardCharsets.UTF_8));
        assertEquals(text,doc.passages().get(0).body()+doc.passages().get(1).body());
        assertEquals("需求分析",doc.category());
    }
    @Test void blindClassification(){
        var row=new Library.Row("a","设计文档.docx","会议纪要",2,1,"页1","实验记录正文",List.of());
        assertEquals("实验记录正文",Synthesis.classifyBody(List.of(row)));
        assertEquals("学习笔记",Synthesis.classification("分类：学习笔记。"));
        assertThrows(BizException.class,()->Synthesis.classification("分类：无效的自造类别"));
    }
    @Test void retrieval(){
        var a=new Library.Row("a","1","计划",1,1,"1","交付批次代号为青岚",List.of("青岚"));
        var b=new Library.Row("b","2","测试",1,1,"1","青岚尚待验收",List.of("青岚"));
        var docs=List.of(a,b);
        assertEquals(List.of(a),Synthesis.rank(docs,"交付批次",false));
        assertEquals(docs,Synthesis.rank(docs,"交付批次",true));
        assertTrue(Synthesis.rank(docs,"珊瑚",true).isEmpty());
        assertTrue(Synthesis.outline(docs).contains("青岚尚待验收"));
        assertEquals("交付批次代号为青岚 [1]",Synthesis.supported("交付批次代号为青岚。日期为2023年。",docs));
        assertEquals("一。二。",Synthesis.clean("一。二。二。\n一。"));
    }
}
