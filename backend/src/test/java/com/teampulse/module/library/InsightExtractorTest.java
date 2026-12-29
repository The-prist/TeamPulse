package com.teampulse.module.library;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.common.exception.BizException;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static com.teampulse.module.library.InsightExtractor.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;

class InsightExtractorTest {
    private static final ObjectMapper JSON=new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    private static List<Library.Row> rows(String body){
        var rows=new ArrayList<Library.Row>();
        for(var p:TextIndex.parse("md",body.getBytes(UTF_8)).passages())
            rows.add(new Library.Row("id","题外文件名.md","手动分类",1,rows.size()+1,p.locator(),p.body(),p.entities()));
        return rows;
    }

    @Test void firstCompleteObjectWinsAndEachTagMustOccurInSample(){
        String body="翡翠项目的观测单元由 ＡＩ 和 ai 管理。提示：问题正常，项目完成。";
        String reply="""
            模型输出
            {"tags":["翡翠","不存在","ＡＩ","ai","提示","问题","正常","项目","手动分类","题外文件名","错,词","翡翠\\t"]}
            {"tags":["观测单元"]}
            """;
        assertEquals(List.of("翡翠","AI"),parse(reply,body,JSON));
        assertTrue(parse("{\"tags\":[]}",body,JSON).isEmpty());
        assertTrue(parse("{\"tags\":[\"不存在\"]}",body,JSON).isEmpty());
        assertTrue(parse("{\"tags\":[\"AI\"]}","TRAIN",JSON).isEmpty());
        assertEquals(List.of("AI"),parse("{\"tags\":[\"AI\"]}","TRAIN 和 AI模型",JSON));
        for(String invalid:List.of("标签","{}","{\"tags\":\"翡翠\"}","{\"tags\":[\"翡翠\"}",
                "{\"tags\":[null]}","{\"tags\":[1]}","{\"tags\":[]}"+"x".repeat(4096))){
            var failure=assertThrows(BizException.class,()->parse(invalid,body,JSON));
            assertTrue(failure.getMessage().contains("本地提取"));
            assertFalse(failure.getMessage().contains("翡翠"));
        }
    }

    @Test void localTopicsUseOnlyPassagesAndNeverDependOnManualMetadata(){
        String body="# 矿物采样\n关键词：石英、浮选\n翡翠项目复核《采样标准》。数据库设计和用户认证同步验证。";
        var rows=rows(body);
        var local=tags(rows,List.of());
        assertTrue(local.containsAll(List.of("矿物采样","石英","浮选")));
        assertTrue(local.stream().allMatch(body::contains));
        assertTrue(local.size()<=6);
        var combined=tags(rows,List.of("采样标准","石英"));
        assertEquals(List.of("采样标准","石英"),combined.subList(0,2));
        assertEquals(6,combined.size());
        assertEquals(combined,Tags.validate(combined));
        assertEquals(List.of(),tags(rows("项目，问题，正常，提示。12345。"),List.of()));
    }

    @Test void samplesThreeRemoteRegionsWithoutBreakingUnicodeOrUsingMetadata(){
        String body="初始章节\n"+"🌱水".repeat(1400)+"\n中心章节\n"+"🌱水".repeat(1400)+"\n末尾章节";
        var rows=rows(body);
        String sample=sample(rows);
        assertTrue(sample.getBytes(UTF_8).length<=3000);
        assertTrue(sample.startsWith("初始章节")&&sample.contains("中心章节")&&sample.endsWith("末尾章节"));
        assertFalse(sample.contains("�")||sample.contains("手动分类")||sample.contains("题外文件名"));
        var excerpts=summary(rows);
        assertEquals(3,excerpts.size());
        for(var excerpt:excerpts){
            var row=rows.get(excerpt.seq()-1);
            assertEquals(row.locator(),excerpt.locator());
            assertTrue(row.body().contains(excerpt.text()));
            assertEquals(excerpt.text(),new String(excerpt.text().getBytes(UTF_8),UTF_8));
            assertTrue(excerpt.text().codePointCount(0,excerpt.text().length())<=150);
        }
    }

    @Test void extractiveSummaryPreservesOriginalLocationAndSkipsRepeatedText(){
        var rows=rows("开头的野外采样记录。\n开头的野外采样记录。\n\n中段的探测数据完整。\n末尾的补充说明。");
        assertEquals(List.of(
            new FileInsights.Excerpt(1,"第1行","开头的野外采样记录。"),
            new FileInsights.Excerpt(3,"第4行","中段的探测数据完整。"),
            new FileInsights.Excerpt(4,"第5行","末尾的补充说明。")),summary(rows));
    }
}
