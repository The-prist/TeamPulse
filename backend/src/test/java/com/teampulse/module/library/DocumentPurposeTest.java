package com.teampulse.module.library;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class DocumentPurposeTest {
    @Test void theHeadingIdentifiesWhatTheDocumentIsFor(){
        assertEquals("会议纪要",TextIndex.classify("季度评审会议纪要\n讨论交付、上线、回归测试及遗留问题。"));
        assertEquals("测试报告",TextIndex.classify("发票打印测试报告。项目组已在周会上讨论发布与上线日期。"));
        assertEquals("学习笔记",TextIndex.classify("数据库课程学习笔记：系统架构与接口设计。"));
        assertEquals("实验记录",TextIndex.classify("光学实验笔记\n改变焦距后观察到光点变暗。"));
    }

    @Test void inferPurposeFromMultipleCluesWithoutAnExplicitCategory(){
        assertEquals("需求分析",TextIndex.classify("仓库管理员希望能够按货架查找物料，以便盘点。"));
        assertEquals("设计文档",TextIndex.classify("服务端将请求放入任务队列，由工作线程取出处理。"));
        assertEquals("交付记录",TextIndex.classify("运维已移交管理工具和源码，接收方确认签收。"));
        assertEquals("测试报告",TextIndex.classify("共运行五组用例，四组通过，一组失败。"));
        assertEquals("会议纪要",TextIndex.classify("出席人有班长和团支书。经讨论决定本周组织义卖。"));
        assertEquals("实验记录",TextIndex.classify("分别加入两种浓度的溶液，记录温度并比较读数。"));
    }

    @Test void incidentalTermsAreInsufficient(){
        assertEquals("其他资料",TextIndex.classify("会议室的空调已报修。"));
        assertEquals("其他资料",TextIndex.classify("商场海报已发布，欢迎光临。"));
        assertEquals("其他资料",TextIndex.classify("订单状态：支付失败。".repeat(5)));
        assertEquals("学习笔记",TextIndex.classify("课堂复习：线性回归模型中参数的定义。"));
    }
}
