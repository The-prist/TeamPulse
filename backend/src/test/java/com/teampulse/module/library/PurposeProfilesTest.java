package com.teampulse.module.library;

import org.junit.jupiter.api.Test;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.stream.IntStream;
import static org.junit.jupiter.api.Assertions.*;

class PurposeProfilesTest {
    private static final String DEV =
            "网关按单号计算分区，消息写入后先返回受理标识。后台从分区依次消费，处理器用唯一索引去重，写入成功后更新游标，超时重试时仍使用原来的标识。";
    private static final String STUDY =
            "想明白了一个容易混淆的地方，栈最后放进去的东西先拿出来，队列则从另一端取走。比如连续压入三个数，最先弹出的是第三个，下回做题先画图再算。";
    private static final String NOTICE =
            "周五下午，社区阅览室举办新书交换活动。欢迎带一本闲置的儿童书来参加，入场时请先在服务台领号码牌，各家庭自行保管随身物品，离开时带走纸袋和水杯。";

    @Test void thePackagedCorpusIsBalancedAndSeparateFromExamplesUnderTest() throws Exception {
        var counts = new HashMap<String, Integer>();
        var seen = new HashSet<String>();
        try (var stream = getClass().getResourceAsStream("/library/purpose-examples.tsv")) {
            assertNotNull(stream);
            try (var reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                for (String line; (line = reader.readLine()) != null;) {
                    var fields = line.split("\t", -1);
                    assertEquals(2, fields.length);
                    assertTrue(PurposeProfiles.LABELS.contains(fields[0]));
                    assertFalse(fields[1].contains(fields[0]));
                    assertTrue(seen.add(fields[1]));
                    counts.merge(fields[0], 1, Integer::sum);
                }
            }
        }
        assertEquals(8, counts.size());
        assertTrue(counts.values().stream().allMatch(n -> n == 15));
        assertTrue(Collections.disjoint(seen, List.of(DEV, STUDY, NOTICE)));
    }

    @Test void inferFromTextWithoutASpecificHeading() {
        assertEquals("设计文档", TextIndex.classify(DEV));
        assertEquals("学习笔记", TextIndex.classify(STUDY));
        assertEquals("实验记录", PurposeProfiles.classify(
                "记录传感器灵敏度。固定光源和距离，只改变光源亮度。每档连续读取十次并取均值，低档的偏差较小，高档的误差逐渐扩大。为排除干扰，换一组电池再重复。"));
        assertEquals("会议纪要", PurposeProfiles.classify(
                "本周二校内广播电台召开设备讨论会。主持人介绍场地限制，几名志愿者提出调整建议，大家一致同意提前半小时到场，由联络员周四前确认车辆。"));
    }

    @Test void explicitPurposeOutweighsAnUnrelatedExample() {
        assertEquals("需求分析", TextIndex.classify("演示系统需求分析\n" + DEV));
        assertEquals("测试报告", TextIndex.classify("压力测试报告\n" + STUDY));
    }

    @Test void incidentalTermsCanYieldToTheFullText() {
        assertEquals("设计文档", TextIndex.classify("课堂" + DEV));
        assertEquals("设计文档", TextIndex.classify(DEV + "每次读取都记录读数。"));
        assertEquals("学习笔记", TextIndex.classify("课堂小结。字典的值可以是列表。"));
        assertEquals("实验记录", TextIndex.classify("把一组读数记录在表格里。"));
    }

    @Test void weakEvidenceAndUnrelatedNoticesAbstain() {
        for (String body : List.of("", "目录", "进度通知。".repeat(100), "invoice-2026 ".repeat(100), NOTICE)) {
            assertEquals("其他资料", TextIndex.classify(body));
        }
    }

    @Test void repeatedTermsDoNotDisplaceTheDecision() {
        assertEquals("设计文档", PurposeProfiles.classify(DEV.repeat(200)));
        assertEquals("其他资料", PurposeProfiles.classify("唯一索引去重。".repeat(500)));
    }

    @Test void characterPairsCannotCrossPunctuation() {
        var scattered = String.join("。", STUDY.split(""));
        assertEquals("其他资料", PurposeProfiles.classify(scattered));
        assertEquals("其他资料", PurposeProfiles.classify(scattered.replace("。", "\n")));
    }

    @Test void independentCallsDoNotLearnFromUploadedContent() {
        IntStream.range(0, 90).parallel().forEach(i -> {
            var doc = List.of(DEV, STUDY, NOTICE).get(i % 3);
            var expected = List.of("设计文档", "学习笔记", "其他资料").get(i % 3);
            assertEquals(expected, PurposeProfiles.classify(doc));
        });
    }
}
