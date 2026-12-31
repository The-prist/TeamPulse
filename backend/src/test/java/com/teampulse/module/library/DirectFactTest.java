package com.teampulse.module.library;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 核验事实型问题的字段、来源和否定语义，同时约束多问题检索与模型选句行为。 */
class DirectFactTest {
    private static final String QUERY = "北辰计划的复核编号是什么？";
    private static final String ANSWER = "北辰计划的复核编号为 NC-621。";
    private static final String HANDOVER = "联调交接单号是 NC-621-B。";
    private static final String ROOM = "北辰计划的会议室在三楼。";

    private Library.Row row(String file, int seq, String text) {
        return new Library.Row(file, file+".docx", "学习笔记", 1, seq, "段落"+seq, text, List.of("北辰计划"));
    }

    private Synthesis.Answer ask(String query, boolean hybrid, Library.Row... records) {
        var rows = List.of(records);
        var ids = rows.stream().map(Library.Row::id).distinct().toList();
        var library = mock(Library.class);
        when(library.rows("p1", ids)).thenReturn(rows);
        var search = mock(SemanticSearch.class);
        when(search.score(eq(query), anyList())).thenAnswer(i -> {
            var scores = new double[((List<?>)i.getArgument(1)).size()];
            java.util.Arrays.fill(scores, .88);
            return scores;
        });
        var service = new Synthesis(new ObjectMapper(), library, new MockEnvironment(), search);
        return service.answer("p1", new Synthesis.Request(ids, "ask", query, true, false, hybrid, "", null));
    }

    @ParameterizedTest @ValueSource(booleans={true, false})
    void onlyQuoteAskedIdentifierAndKeepOriginalSource(boolean hybrid) {
        var good = row("笔记", 2, ANSWER);
        var result = ask(QUERY, hybrid, row("清单",1,HANDOVER), good, row("笔记",3,ROOM));
        assertEquals(ANSWER+" [1]", result.text());
        assertEquals(List.of(good), result.sources());
        assertEquals(1, result.reasons().size());
    }

    @ParameterizedTest @ValueSource(booleans={true, false})
    void noMatchWhenOnlySharedTermsOrAnotherField(boolean hybrid) {
        var result = ask(QUERY, hybrid, row("清单",1,"北辰计划需要归档资料。"),
            row("清单",2,"北辰计划的验收编号为 NC-809。"), row("清单",3,HANDOVER));
        assertEquals("无匹配", result.engine());
        assertTrue(result.sources().isEmpty());
        assertTrue(result.reasons().isEmpty());
    }

    @Test void aDifferentSubjectAndMissingValuesAreNotAnswers() {
        var result = ask(QUERY,true,row("其他",1,"远航计划的复核编号为 YH-234。"),
            row("说明",1,"北辰计划的复核编号未提供。"),row("说明",2,QUERY));
        assertEquals("无匹配", result.engine());
        assertTrue(result.sources().isEmpty());
    }

    @Test void preserveOriginalPunctuationAndDoNotAppendNearbyText() {
        var line = "设备Ａ的序列号：ＨＺ－０９。";
        var good = row("设备",1,"安装说明。"+line+"负责人是李工。");
        var result = ask("请问设备A的序列号是多少？", true, good);
        assertEquals(line+" [1]", result.text());
        assertEquals(List.of(good), result.sources());
    }

    @Test void doNotDropConflictingOriginalsOrMisnumberTheirCitations() {
        var other = "北辰计划的复核编号为 NC-622。";
        var first = row("甲",1,ANSWER);
        var second = row("乙",1,other);
        var result = ask(QUERY,true,first, row("丙",1,HANDOVER),second);
        assertEquals(ANSWER+" [1]\n"+other+" [2]",result.text());
        assertEquals(List.of(first,second),result.sources());
    }

    @Test void ordinaryMultiPartQuestionsRetainContext() {
        var result = ask("北辰计划的会议室和复核编号是什么？",true,row("笔记",1,ROOM),row("笔记",2,ANSWER));
        assertTrue(result.text().contains(ROOM));
        assertTrue(result.text().contains(ANSWER));
    }

    @ParameterizedTest @ValueSource(booleans={true,false})
    void roomAndDocumentNumbersCannotAnswerAHeadcountQuestion(boolean hybrid) {
        var result = ask("北辰研讨会的参会人数是多少？",hybrid,
            row("会议",1,"北辰研讨会地点为东楼 B103 会议室。"),
            row("会议",2,"资料有 60 份。"), row("会议",3,"远航研讨会有 30 人参加。"));
        assertEquals("无匹配",result.engine());
        assertTrue(result.sources().isEmpty());
    }

    @Test void explicitAndParaphrasedAttendanceHaveToContainTheSubject() {
        var one = row("纪要",1,"北辰研讨会共有二十人参加。");
        var two = row("签到表",1,"北辰研讨会的出席人数为 23 人。");
        var result = ask("北辰研讨会的参会人数是多少？",true,one,
            row("其他",1,"远航研讨会的参会人数为 28 人。"),two);
        // 两项内容同样有效，排序可以随向量分数而变，但编号必须回指各自的原句。
        assertEquals(java.util.Set.of(one,two),java.util.Set.copyOf(result.sources()));
        assertEquals(2,result.sources().size());
        assertEquals(result.sources().get(0).body()+" [1]\n"+result.sources().get(1).body()+" [2]",result.text());
    }

    @Test void ignoreMeetingTitleAndDoNotAttachTheDocumentIdToTheName() {
        var main = row("复盘",2,"北辰交付的负责人是许安，文件编号是 NC-77。");
        var result = ask("北辰交付的负责人是谁？",true,row("复盘",1,"北辰交付复盘"),
            main,row("复盘",3,"本次交付为测试专用。"));
        assertEquals("北辰交付的负责人是许安 [1]",result.text());
        assertEquals(List.of(main),result.sources());
    }

    @Test void keepTheQuantityBoundToItsNoun() {
        var good = row("记录",2,"本轮共归档 48 份设计文档，抽样 9 份。");
        var result = ask("本轮共归档了多少份设计文档？",true,
            row("记录",1,"本轮共归档 10 份交接单。"),good,row("记录",3,"本轮归档记录"));
        assertEquals("本轮共归档 48 份设计文档 [1]",result.text());
        assertEquals(List.of(good),result.sources());
    }

    @Test void meetingLocationKeepsOnlyTheDirectSource() {
        var good = row("通知",1,"北辰研讨会地点为东楼 B103 会议室。");
        var result = ask("北辰研讨会的地点在哪里？",false,good,
            row("通知",2,"北辰研讨会的议题是项目预算。"));
        assertEquals(good.body()+" [1]",result.text());
        assertEquals(List.of(good),result.sources());
    }

    @Test void placeholdersAreNotPositiveEvidence() {
        assertEquals("无匹配",ask(QUERY,true,row("纪要",1,"北辰计划的复核编号为 N/A。")).engine());
        assertEquals("无匹配",ask("北辰计划的负责人是谁？",true,
            row("纪要",1,"北辰计划的负责人是待定。")).engine());
    }

    @Test void identifiersCanCarryAChineseDocumentNumber() {
        var good = row("档案",1,"北辰计划的复核编号为北档〔2026〕18号。");
        assertEquals(good.body()+" [1]",ask(QUERY,false,good).text());
    }

    @ParameterizedTest @ValueSource(booleans={true,false})
    void pageContextAndChineseCodeRemainUsable(boolean hybrid) {
        var page=row("交接",1,"交接记录\n杉木已移交资料。\n联调编号为「秋灯」。");
        var other=row("日志",1,"杉林已移交资料。\n联调编号为「秋叶」。");
        var answer=ask("请问杉木的联调编号是什么？",hybrid,page,other);
        assertEquals("联调编号为「秋灯」。 [1]",answer.text());
        assertEquals(List.of(page),answer.sources());
    }

    @Test void sameFieldCanBeQualifiedByThePrecedingClauseOnly() {
        var r=row("纪要",1,"海风行动由一组负责，归档编号为汀兰。");
        assertEquals("归档编号为汀兰。 [1]",ask("海风行动的归档编号是什么？",true,r).text());
        assertTrue(ask("海风行动的归档编号是什么？",true,
            row("纪要",1,"海风行动已完成。沿江行动的归档编号为沿海。")).sources().isEmpty());
    }

    @ParameterizedTest @ValueSource(strings={"北辰研讨会参会人数是多少？","北辰研讨会的参会人数？",
        "请问，北辰研讨会有多少人参加？","北辰研讨会有几人参会？","北辰研讨会的参会人数是多少人？"})
    void commonHeadcountFormsFailClosed(String question) {
        var other=row("签到",1,"北辰研讨会的地点为 503 室。");
        assertTrue(ask(question,true,other).sources().isEmpty(),question);
        var actual=row("纪要",1,"北辰研讨会共有 16 人参加。");
        assertEquals(List.of(actual),ask(question,true,other,actual).sources());
    }

    @ParameterizedTest @ValueSource(strings={"北辰计划的复核编号为 NC-621，已作废。",
        "北辰计划的复核编号为 NC-621。此编号已撤销。","北辰计划的复核编号为 NC-621（失效）。",
        "北辰计划的复核编号为待补充。","北辰计划的复核编号是什么？"})
    void noAssertionForWithdrawnOrMissingCode(String line) {
        assertEquals("无匹配",ask(QUERY,true,row("归档",1,line)).engine());
    }

    @Test void currentReplacementWinsOverCancelledNumber() {
        var r=row("归档",1,"北辰计划的复核编号为 NC-621，已作废。北辰计划的复核编号为 NC-624。");
        assertEquals("北辰计划的复核编号为 NC-624。 [1]",ask(QUERY,true,r).text());
    }

    @ParameterizedTest @ValueSource(strings={"尚未确定","暂时未知","还没决定","未指定","待确认","谁"})
    void placeholdersAreNotStaffNames(String text) {
        assertTrue(ask("北辰计划的负责人是谁？",false,
            row("报告",1,"北辰计划的负责人是"+text+"。")).sources().isEmpty());
    }

    @Test void onlyUpToFourDirectSourcesMayEnterTheAnswer() {
        var rows=java.util.stream.IntStream.range(1,8)
            .mapToObj(i -> row("档案"+i,1,"北辰计划的复核编号为 AB-"+i+"。")).toArray(Library.Row[]::new);
        var answer=ask(QUERY,true,rows);
        assertEquals(4,answer.text().lines().count());
        assertEquals(4,answer.sources().size());
        assertEquals(4,answer.reasons().size());
    }

    @Test void hybridStillScoresEvidenceAndReportsFallback() {
        var original=row("合规",1,ANSWER);
        var library=mock(Library.class);
        var ids=List.of(original.id());
        when(library.rows("p1",ids)).thenReturn(List.of(original));
        var semantic=mock(SemanticSearch.class);
        when(semantic.score(eq(QUERY),anyList())).thenThrow(TextIndex.invalid("无法连接"));
        var service=new Synthesis(new ObjectMapper(),library,new MockEnvironment(),semantic);
        var result=service.answer("p1",new Synthesis.Request(ids,"ask",QUERY,true,false,true,"",null));
        verify(semantic).score(QUERY,List.of(original));
        assertEquals("向量服务不可用，已按关键词检索",result.retrieval());
        assertEquals(ANSWER+" [1]",result.text());
    }

    @Test void noFieldMeansNoCloudCallEvenWithModelEnabled() {
        var library=mock(Library.class);
        var ids=List.of("无编号");
        when(library.rows("p1",ids)).thenReturn(List.of(row("无编号",1,ROOM)));
        var http=mock(java.net.http.HttpClient.class);
        var service=new Synthesis(new ObjectMapper(),library,new MockEnvironment(),null,http);
        var result=service.answer("p1",new Synthesis.Request(ids,"ask",QUERY,true,true,false,"",null));
        assertEquals("无匹配",result.engine());
        verifyNoInteractions(http);
    }

    @Test void courseTypeCanStandInForTheFullNameWithinSelectedFiles() {
        var note=row("原文",1,"青藤工程课程的复核编号为 QT-21。");
        var statement=row("其他",1,"理工学院的复核编号为 KL-19。");
        var result=ask("课程的复核编号是什么？",true,statement,note);
        assertEquals(List.of(note),result.sources());
        assertEquals(note.body()+" [1]",result.text());
    }

    @Test void modelCanPrioritizeAnExistingQuoteButNeverRewriteIt() {
        var first=row("首批",1,ANSWER);
        var second=row("复审",1,"北辰计划的复核编号为 AX-900。");
        var docs=List.of(first,second);
        var fact=DirectFact.find(QUERY,docs);
        assertNotNull(fact);
        assertEquals(second.body()+" [2]\n"+ANSWER+" [1]",fact.quote(docs,"应使用 AX-900，另一个代码为 ZZ-800。"));
    }

    @Test void feeQuestionNeedsAValueForTheSpecificCharge() {
        var cost=row("账目",1,"春茗展览的报名费用为 300 元。");
        var venue=row("纪要",1,"春茗展览的场地费用为 850 元。");
        assertEquals("无匹配",ask("春茗展览的停车费用是多少？",true,cost,venue).engine());
        assertEquals(List.of(venue),ask("春茗展览的场地费用是多少？",false,cost,venue).sources());
    }

    @Test void complexDemonstrationQuestionIsStillAnOpenQuestion() {
        var list=List.of(row("资料",1,ANSWER));
        for (String query:List.of("穿云平台的联调编号及遗留问题","北辰计划的会议室和复核编号是什么？",
                "说明两份归档材料之间的差异","如何申请工单编号","项目总结要说明什么？")) {
            assertNull(DirectFact.find(query,list),query);
        }
    }

    @ParameterizedTest @ValueSource(booleans={true,false})
    void aQualifiedVenueMustBelongToTheNamedEvent(boolean hybrid) {
        var right=row("现场",1,"晨星计划的技术交流地点在锦绣楼一层，签到时间为八点。");
        var other=row("易混",1,"晨光计划的技术交流地点在图书馆。");
        var different=row("闭幕",1,"晨星计划的闭幕地点为学术厅。");
        var result=ask("晨星计划的技术交流地点在哪里？",hybrid,other,right,different);
        assertEquals(List.of(right),result.sources());
        assertEquals("晨星计划的技术交流地点在锦绣楼一层 [1]",result.text());
        assertTrue(ask("晨星计划的技术交流地点在哪里？",hybrid,different,other).sources().isEmpty());
        assertTrue(ask("晨星计划的技术交流会场在哪里？",hybrid,different,other).sources().isEmpty());
    }

    @ParameterizedTest @ValueSource(strings={"晨星下周将安排成果发布。","晨星的成果发布。","晨星安排成果发布。"})
    void aVenueCanFollowTheSpecificEventInTheSameVersion(String intro) {
        var venue=row("纪要",2,"会场位于海棠厅，时间待定。");
        var result=ask("晨星的成果发布会场在哪里？",true,row("纪要",1,intro),venue);
        assertEquals(List.of(venue),result.sources());
        assertEquals("会场位于海棠厅 [1]",result.text());
    }

    @ParameterizedTest @ValueSource(strings={"晨星二期安排成果发布。","晨光的成果发布。","晨星安排结业典礼。","晨星与月华筹备成果发布。"})
    void competingSubjectsCannotLendAVenueToAnEvent(String intro) {
        var venue=row("纪要",2,"会场位于松林厅。");
        assertTrue(ask("晨星的成果发布会场在哪里？",true,row("纪要",1,intro),venue).sources().isEmpty());
    }

    @Test void preciseLocationsAndCompoundQuestionsUseDifferentPaths() {
        var record=row("项目",1,"芦笛计划的寄送地址为滨江路 50 号。");
        assertEquals(List.of(record),ask("芦笛计划的寄送地址在哪里？",true,record).sources());
        assertTrue(ask("芦笛计划的注册地址在哪里？",true,record).sources().isEmpty());
        assertNull(DirectFact.find("芦笛计划的负责人和开幕地点在哪里？",List.of(record)));
    }

    @ParameterizedTest @ValueSource(booleans={false,true})
    void exactEventEvidenceSurvivesAShortClauseAndUnavailableVectorService(boolean hybrid) {
        String q="北辰的模型讲座地点在哪里？";
        var intro=row("本周",1,"北辰明天将举办模型讲座。");
        var detail=row("本周",2,"地址为阶梯教室。");
        var wrong=row("下周",1,"北辰的嘉宾交流地点为信息楼。");
        var docs=List.of(intro,detail,wrong);
        var ids=List.of("本周","下周");
        var library=mock(Library.class);
        when(library.rows("p1",ids)).thenReturn(docs);
        var semantic=mock(SemanticSearch.class);
        when(semantic.score(eq(q),anyList())).thenThrow(TextIndex.invalid("无法连接"));
        var service=new Synthesis(new ObjectMapper(),library,new MockEnvironment(),semantic);
        var result=service.answer("p1",new Synthesis.Request(ids,"ask",q,true,false,hybrid,"",null));
        assertEquals(List.of(detail),result.sources());
        assertEquals("地址为阶梯教室。 [1]",result.text());
        assertTrue(result.reasons().get(0).contains("对象见同版前一段"));
        if(hybrid)verify(semantic).score(q,List.of(detail));
    }

    @Test void comparableProjectNamesMustNotDetermineEachOthersSignInInstructions() {
        var good=new Library.Row("a","通知.txt","其他资料",1,1,"第 1 段",
            "霁月项目集中报到，入口在南门。",List.of("霁月"));
        var wrong=new Library.Row("b","须知.txt","其他资料",1,1,"第 1 段",
            "霁云项目集中报到，入口在北门。",List.of("霁云"));
        for(boolean hybrid:List.of(true,false)){
            assertEquals(List.of(good),ask("哪个入口可以在霁月项目报到",hybrid,wrong,good).sources());
            var both=ask("对比霁云项目和霁月项目报到入口的差异",hybrid,good,wrong);
            assertEquals(2,both.sources().size());
        }
    }

    @ParameterizedTest @ValueSource(booleans={false,true})
    void adjacentSubjectMustHaveTheSameFileRevisionAndSequence(boolean hybrid) {
        var title=row("甲",1,"冰河系统已交接。");
        var code=row("甲",2,"联调编号为白鹿。");
        String question="冰河系统的联调编号是什么？";
        var result=ask(question,hybrid,title,code);
        assertEquals(code.body()+" [1]",result.text());
        assertEquals(List.of(code),result.sources());
        assertTrue(result.reasons().get(0).contains("前一段"));
        for (var other:List.of(row("乙",2,code.body()),row("甲",3,code.body()),
                new Library.Row("甲","甲.docx","学习笔记",2,2,"段落2",code.body(),List.of()))) {
            assertEquals("无匹配",ask(question,hybrid,title,other).engine());
        }
    }

    @Test void cancellationMustReferToTheImmediatelyAdjacentVersion() {
        var code=row("甲",1,ANSWER);
        assertTrue(ask(QUERY,true,code,row("甲",2,"此编号已作废。")).sources().isEmpty());
        assertEquals(List.of(code),ask(QUERY,true,code,row("乙",2,"此编号已作废。")).sources());
    }

    @ParameterizedTest @ValueSource(strings={"北辰二期完成验收。","北辰A已交付。","北辰山的移交记录。"})
    void prefixesCannotIdentifyAnotherSubject(String lead) {
        var result=ask("北辰的复核编号是什么？",true,row("档案",1,lead),row("档案",2,"复核编号为 BC-19。"));
        assertEquals("无匹配",result.engine());
    }

    @ParameterizedTest @ValueSource(strings={"已作废。","，但已作废。","，已改为 X-17。","。\n已撤销。","。\n  \n本编号已停用。"})
    void invalidationCanFollowPunctuationOrWhitespace(String tail) {
        assertTrue(ask(QUERY,false,row("档案",1,"北辰计划的复核编号为 X-12"+tail)).sources().isEmpty());
    }

    @ParameterizedTest @ValueSource(strings={"另行通知","目前尚未确定","何时指定的","暂时未知"})
    void deferralIsNotAPersonOrIdentifier(String placeholder) {
        assertTrue(ask(QUERY,true,row("档案",1,"北辰计划的复核编号为"+placeholder+"。")).sources().isEmpty());
        assertTrue(ask("北辰计划的负责人是谁？",true,
            row("档案",1,"北辰计划的负责人是"+placeholder+"。")).sources().isEmpty());
    }

    @Test void retainGenuineNamesAndExcludeCancelledLocations() {
        var place=row("纪要",1,"北辰会议地点为未央大厦。");
        var cancelled=row("旧版",1,"北辰会议地点为西楼203室（已取消）。");
        assertEquals(List.of(place),ask("北辰会议地点是哪里？",true,place,cancelled).sources());
        var lead=row("纪要",2,"北辰会议负责人是陈述。");
        assertEquals(List.of(lead),ask("请问北辰会议负责人是？",true,lead,place).sources());
    }

    @ParameterizedTest @ValueSource(strings={"实际参会人数为 15 人。","参会人数：共 15 人。","出席人数为合计 15 人。"})
    void actualAttendanceIncludesCountButExcludesForecast(String detail) {
        var r=row("纪要",1,"北辰会议"+detail);
        var plan=row("通知",1,"北辰会议预计参会人数为 20 人。");
        assertEquals(List.of(r),ask("北辰会议的参会人数是多少？",true,plan,r).sources());
    }
}
