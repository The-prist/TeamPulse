package com.teampulse.module.library;

import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class EvidenceTest {
    final List<Library.Row> docs=List.of(
        new Library.Row("1","a","指南",1,1,"段落1","账户口令遗忘后可通过邮箱重新设置。",List.of("青岚")),
        new Library.Row("2","b","日志",1,1,"段落2","本次发布于周一完成。",List.of("青岚")));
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
}
