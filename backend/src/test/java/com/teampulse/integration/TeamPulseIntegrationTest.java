package com.teampulse.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.module.user.entity.User;
import com.teampulse.module.user.mapper.UserMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.util.LinkedMultiValueMap;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 集成测试：用真实的 MySQL 容器跑完整链路。
 *
 * <p>与单元测试的区别：这里会真的启动 Spring 容器、执行 Flyway、走 HTTP 接口，
 * 覆盖「单元测试测不到」的部分——迁移能否在空库跑通、管理员是否被正确赋予 RBAC 角色、
 * 打卡验签与幂等是否真的生效。
 *
 * <p>本机没有 Docker 时整类自动跳过（{@code disabledWithoutDocker = true}），
 * 不会让 {@code mvn test} 变红。
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
// Release scheduled workers and the connection pool before the class-scoped MySQL stops.
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class TeamPulseIntegrationTest {

    private static final String ADMIN_PASSWORD = "It@Test2026";
    private static final DateTimeFormatter PUNCH_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    @Container
    static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.0")
            .withDatabaseName("teampulse")
            .withUsername("root")
            .withPassword("it-root-pwd")
            // 与生产一致：utf8mb4 + 东八区，避免中文/时间在迁移与断言里出现差异
            .withCommand("--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci",
                    "--default-time-zone=+08:00");

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", MYSQL::getJdbcUrl);
        registry.add("spring.datasource.username", MYSQL::getUsername);
        registry.add("spring.datasource.password", MYSQL::getPassword);
        registry.add("teampulse.mqtt.enabled", () -> false);
        registry.add("LIBRARY_EMBEDDING_PREWARM", () -> false);
        registry.add("teampulse.bootstrap.enabled", () -> true);
        registry.add("teampulse.bootstrap.admin-password", () -> ADMIN_PASSWORD);
        // 测试环境用固定密钥，避免依赖外部环境变量
        registry.add("teampulse.jwt.secret", () -> "it-test-secret-0123456789abcdef0123456789abcdef");
    }

    @Autowired
    TestRestTemplate rest;

    @Autowired
    ObjectMapper json;

    @Autowired
    UserMapper userMapper;

    @Autowired
    PasswordEncoder passwordEncoder;

    @Autowired
    JdbcTemplate db;

    // ---------------------------------------------------------------- 工具

    @BeforeEach
    void useJdkHttpClient() {
        // HttpURLConnection throws HttpRetryException for a streamed POST with a 401 response.
        rest.getRestTemplate().setRequestFactory(new JdkClientHttpRequestFactory());
    }

    private JsonNode post(String path, Object body, String token) {
        return send(HttpMethod.POST, path, body, token);
    }

    private JsonNode send(HttpMethod method, String path, Object body, String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (token != null) {
            headers.setBearerAuth(token);
        }
        ResponseEntity<String> res = rest.exchange(path, method,
                new HttpEntity<>(body, headers), String.class);
        return parse(res);
    }

    private JsonNode parse(ResponseEntity<String> res) {
        try {
            JsonNode node = json.readTree(res.getBody() == null ? "{}" : res.getBody());
            ((com.fasterxml.jackson.databind.node.ObjectNode) node).put("_status", res.getStatusCode().value());
            return node;
        } catch (Exception ex) {
            throw new IllegalStateException("响应不是合法 JSON: " + res.getBody(), ex);
        }
    }

    private JsonNode get(String path, String token) {
        HttpHeaders headers = new HttpHeaders();
        if (token != null) {
            headers.setBearerAuth(token);
        }
        return parse(rest.exchange(path, HttpMethod.GET, new HttpEntity<>(headers), String.class));
    }

    private String login(String username, String password) {
        JsonNode res = post("/api/v1/auth/login", Map.of("username", username, "password", password), null);
        assertThat(res.get("_status").asInt()).as("登录应成功: %s", res).isEqualTo(200);
        return res.path("data").path("token").asText();
    }

    private static String hmacSha256Hex(String secret, String message) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }

    /** 造一个普通员工，用于验证「只有本人数据」的数据范围 */
    private User ensureEmployee(String username, String employeeNo) {
        User existing = userMapper.findByEmployeeNo(employeeNo);
        if (existing != null) {
            return existing;
        }
        User user = new User();
        user.setUsername(username);
        user.setPassword(passwordEncoder.encode("123456"));
        user.setNickname("集成测试员工");
        user.setEmail(username + "@it.local");
        user.setPhone("13900000000");
        user.setEmployeeNo(employeeNo);
        user.setRole("employee");
        user.setStatus("active");
        user.setDepartmentId(2L);
        userMapper.insert(user);
        return user;
    }

    // ---------------------------------------------------------------- 用例

    @Test
    @DisplayName("新注册员工无需工号即可查看本人考勤和补卡申请，不能读取管理规则")
    void registeredEmployeeCanLoadAttendance() {
        String username = "attendance_new";
        String password = "It@New2026";
        JsonNode registered = post("/api/v1/auth/register", Map.of(
                "username", username, "password", password, "email", username + "@example.invalid"), null);
        assertThat(registered.path("_status").asInt()).isEqualTo(200);
        String token = login(username, password);
        assertThat(get("/api/v1/auth/me", token).path("data").path("role").asText()).isEqualTo("employee");
        for (String path : new String[]{"/api/v1/attendance/my", "/api/v1/makeup/mine?page=1&size=20"}) {
            JsonNode result = get(path, token);
            assertThat(result.path("_status").asInt()).as(path).isEqualTo(200);
            assertThat(result.path("code").asInt(-1)).as(path).isZero();
        }
        assertThat(get("/api/v1/attendance/rule", token).path("_status").asInt()).isEqualTo(403);
    }

    @Test
    @DisplayName("空库迁移后管理员可登录且健康检查正常")
    void flywayRunsOnEmptyDatabase() {
        String token = login("admin", ADMIN_PASSWORD);
        assertThat(token).isNotBlank();
        // 能查到用户即说明 user 表已建好；再用 health 确认上下文正常
        JsonNode health = get("/actuator/health", null);
        assertThat(health.path("status").asText()).isEqualTo("UP");
    }

    @Test
    @DisplayName("全新库的管理员必须是 sysadmin，且携带 22 个权限点")
    void bootstrapAdminHasRbacRole() {
        JsonNode res = post("/api/v1/auth/login", Map.of("username", "admin", "password", ADMIN_PASSWORD), null);
        JsonNode data = res.path("data");
        assertThat(data.path("role").asText()).isEqualTo("sysadmin");
        assertThat(data.path("dataScope").asText()).isEqualTo("ALL");
        assertThat(data.path("permissions")).hasSize(22);
        // 这条断言是回归保护：曾经 bootstrap 写死旧角色值 "admin"，导致全新库管理员权限为 0
        assertThat(data.path("permissions").toString()).contains("user:manage").contains("audit:view");
    }

    @Test
    @DisplayName("未认证访问受保护接口返回 401")
    void anonymousIsRejected() {
        JsonNode res = get("/api/v1/user/list", null);
        assertThat(res.get("_status").asInt()).isEqualTo(401);
    }

    @Test
    @DisplayName("打卡上报：验签失败被拒、合法报文成功、重复报文幂等且不新增记录")
    void punchVerifyAndIdempotency() {
        // 取 bootstrap 生成的演示设备密钥
        JsonNode devices = get("/api/v1/devices?page=1&size=5", login("admin", ADMIN_PASSWORD));
        JsonNode first = devices.path("data").path("records").get(0);
        assertThat(first).as("应有演示设备").isNotNull();
        String sn = first.path("deviceSn").asText();
        // 设备密钥只在注册/轮换时可见，这里用列表接口拿不到 → 直接用管理员轮换一次拿新密钥
        JsonNode rotated = send(HttpMethod.PUT, "/api/v1/devices/" + first.required("id").asLong() + "/secret", Map.of(),
                login("admin", ADMIN_PASSWORD));
        assertThat(rotated.get("_status").asInt()).isEqualTo(200);
        String secret = rotated.path("data").path("secret").asText();
        assertThat(secret).hasSize(64);

        ensureEmployee("it_employee", "IT1001");
        String punchTime = LocalDateTime.now().withNano(0).format(PUNCH_FORMAT);
        String nonce = "it-" + UUID.randomUUID();
        String canonical = String.join("|", sn, "IT1001", punchTime, nonce);
        String sign = hmacSha256Hex(secret, canonical);

        // 1) 坏签名 → 拒绝（设备侧错误码 60003，HTTP 401）
        JsonNode bad = post("/iot/v1/punch", Map.of(
                "deviceSn", sn, "employeeNo", "IT1001", "punchTime", punchTime,
                "nonce", nonce + "-bad", "sign", "deadbeef"), null);
        assertThat(bad.get("_status").asInt()).isEqualTo(401);

        // 2) 合法报文 → 成功
        Map<String, Object> payload = Map.of(
                "deviceSn", sn, "employeeNo", "IT1001", "punchTime", punchTime,
                "nonce", nonce, "sign", sign);
        JsonNode ok = post("/iot/v1/punch", payload, null);
        assertThat(ok.get("_status").asInt()).as("合法报文应成功: %s", ok).isEqualTo(200);

        // 3) 同一报文重发 → 幂等（仍 200，但记录数不变）
        long before = countRecords(sn);
        JsonNode dup = post("/iot/v1/punch", payload, null);
        long after = countRecords(sn);
        assertThat(dup.get("_status").asInt()).isEqualTo(200);
        assertThat(after).as("重复报文不应新增记录").isEqualTo(before);
    }

    @Test
    @DisplayName("数据范围：员工只能看到自己的打卡，管理员能看到更多")
    void dataScopeIsolation() {
        User employee = ensureEmployee("it_scope_user", "IT1002");
        String adminToken = login("admin", ADMIN_PASSWORD);
        String employeeToken = login("it_scope_user", "123456");

        JsonNode adminView = get("/api/v1/attendance/records?page=1&size=200", adminToken);
        JsonNode selfView = get("/api/v1/attendance/records?page=1&size=200", employeeToken);
        assertThat(adminView.get("_status").asInt()).isEqualTo(200);
        assertThat(selfView.get("_status").asInt()).isEqualTo(200);

        // 员工范围的查询必须只包含自己（这里用总条数比较：员工 ≤ 管理员）
        long adminTotal = adminView.path("data").path("total").asLong();
        long selfTotal = selfView.path("data").path("total").asLong();
        assertThat(selfTotal).isLessThanOrEqualTo(adminTotal);

        // 员工访问管理端接口应 403
        JsonNode deny = get("/api/v1/user/list?page=1&size=1", employeeToken);
        assertThat(deny.get("_status").asInt()).isEqualTo(403);
        assertThat(employee.getUserId()).isNotNull();
    }

    private JsonNode upload(String path, String token, String name, String text, String... fields) {
        var form = new LinkedMultiValueMap<String, Object>();
        form.add("file", new ByteArrayResource(text.getBytes(StandardCharsets.UTF_8)) {
            @Override public String getFilename() { return name; }
        });
        for (int i = 0; i < fields.length; i += 2) form.add(fields[i], fields[i + 1]);
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return parse(rest.postForEntity(path + "/upload", new HttpEntity<>(form, headers), String.class));
    }

    private JsonNode file(String path, String token, String id) {
        for (var item : get(path, token).required("data")) {
            if (item.path("id").asText().equals(id)) return item;
        }
        throw new AssertionError("文件列表中没有 " + id);
    }

    private JsonNode search(String path, String token, String query) {
        var headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return parse(rest.exchange(path + "/search?q={q}", HttpMethod.GET, new HttpEntity<>(headers),
                String.class, query)).required("data");
    }

    private Map<String, Object> change(String id, int revision, int tagVersion, String... tags) {
        return Map.of("id", id, "revision", revision, "tagVersion", tagVersion, "tags", List.of(tags));
    }

    private int tagStatus(String path, String token, Object... changes) {
        return send(HttpMethod.PUT, path + "/tags", Map.of("changes", List.of(changes)), token)
                .required("_status").asInt();
    }

    @Test
    @DisplayName("文件标签：上传、正文优先、精确检索、替换、回退、回收站和清理")
    void libraryTagLifecycle() {
        User owner = ensureEmployee("it_tag_history", "IT2201");
        String token = login(owner.getUsername(), "123456");
        String path = "/api/v1/library/p" + owner.getUserId();
        var uploaded = upload(path, token, "alpha.txt", "Alpha 正文", "tag", "＃Ａlpha",
                "tag", "alpha", "tag", " 青岚 ", "category", " 手动分类 ");
        assertThat(uploaded.required("data").isTextual()).isTrue();
        String id = uploaded.path("data").asText();
        var initial = file(path, token, id);
        assertThat(initial.required("tagVersion").asInt()).isZero();
        assertThat(initial.required("tags")).extracting(t -> t.asText()).containsExactly("Alpha", "青岚");
        upload(path, token, "body-only.txt", "#Alpha 只有正文").required("data");
        var exact = search(path, token, "#ＡＬＰＨＡ");
        assertThat(exact).hasSize(1);
        assertThat(exact.get(0).required("id").asText()).isEqualTo(id);
        assertThat(exact.get(0).required("excerpt").asText()).isEqualTo("#Alpha");
        assertThat(search(path, token, "#Alp")).isEmpty();
        assertThat(search(path, token, "岚").get(0).required("locator").asText()).isEqualTo("标签");
        assertThat(search(path, token, "ＬＰＨ").get(0).required("excerpt").asText()).isEqualTo("#Alpha");
        assertThat(search(path, token, "Alpha")).hasSize(2)
                .allMatch(hit -> hit.path("locator").asText().equals("第1行"));
        assertThat(post(path + "/passages", List.of(id), token).required("data").toString()).doesNotContain("青岚");

        for (String field : List.of("tag", "category")) {
            assertThat(upload(path, token, "new.txt", "周会", "replace", id, field, "新")
                    .required("_status").asInt()).isEqualTo(400);
        }
        assertThat(upload(path, token, "new.txt", "周会", "replace", id).required("data").asText()).isEqualTo(id);
        assertThat(file(path, token, id).required("tags")).isEqualTo(initial.required("tags"));
        assertThat(tagStatus(path, token, change(id, 1, 0, "过期"))).isEqualTo(409);
        assertThat(tagStatus(path, token, change(id, 2, 0, "Beta"))).isEqualTo(200);
        var edited = file(path, token, id);
        assertThat(edited.required("revision").asInt()).isEqualTo(2);
        assertThat(edited.required("tagVersion").asInt()).isEqualTo(1);
        assertThat(edited.required("category").asText()).isEqualTo("手动分类");
        assertThat(search(path, token, "#Alpha")).isEmpty();
        assertThat(post(path + "/" + id + "/versions/1/restore", null, token).path("_status").asInt()).isEqualTo(200);
        var reverted = file(path, token, id);
        assertThat(reverted.required("revision").asInt()).isEqualTo(3);
        assertThat(reverted.required("tagVersion").asInt()).isEqualTo(2);
        assertThat(reverted.required("tags")).isEqualTo(initial.required("tags"));
        assertThat(tagStatus(path, token, change(id, 3, 0, "过期"))).isEqualTo(409);

        String trash = path + "/trash/" + id;
        send(HttpMethod.DELETE, path + "/" + id, null, token);
        assertThat(search(path, token, "#Alpha")).isEmpty();
        assertThat(tagStatus(path, token, change(id, 3, 2))).isEqualTo(404);
        post(trash + "/restore", null, token);
        assertThat(file(path, token, id).required("tags")).isEqualTo(initial.required("tags"));
        send(HttpMethod.DELETE, path + "/" + id, null, token);
        assertThat(send(HttpMethod.DELETE, trash, null, token).path("_status").asInt()).isEqualTo(200);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM library_item WHERE id=?", Integer.class, id)).isZero();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM library_version WHERE item_id=?", Integer.class, id)).isZero();
    }

    @Test
    @DisplayName("文件标签：私有标签不随共享发布，批量更新需要逐项授权且原子提交")
    void libraryTagPermissions() {
        User owner = ensureEmployee("it_tag_owner", "IT2202");
        String token = login(owner.getUsername(), "123456");
        String leader = login("admin", ADMIN_PASSWORD);
        long team = post("/api/v1/team", Map.of("teamName", "标签权限测试"), leader)
                .required("data").required("teamId").asLong();
        assertThat(post("/api/v1/team/" + team + "/members", Map.of("teamId", team, "userId", owner.getUserId()),
                leader).required("_status").asInt()).isEqualTo(200);
        String path = "/api/v1/library/t" + team;
        String personal = "/api/v1/library/p" + owner.getUserId();
        String source = upload(personal, token, "mine.txt", "正文", "tag", "私密").required("data").asText();
        assertThat(get(personal + "/search?q=private", leader).required("_status").asInt()).isEqualTo(403);
        String copy = post(personal + "/" + source + "/share?target=t" + team, null, token).required("data").asText();
        assertThat(file(path, leader, copy).required("tags")).isEmpty();
        assertThat(search(path, token, "私密")).isEmpty();
        assertThat(search(personal, token, "私密")).hasSize(1);
        String other = upload(path, leader, "other.txt", "正文", "tag", "公开").required("data").asText();
        var mine = change(copy, 1, 0, "我的");
        var theirs = change(other, 1, 0, "团队");
        assertThat(tagStatus(path, token, mine, theirs)).isEqualTo(403);
        assertThat(tagStatus(path, token, change(source, 1, 0))).isEqualTo(404);
        assertThat(file(path, token, copy).required("tagVersion").asInt()).isZero();
        assertThat(tagStatus(path, leader, mine, theirs)).isEqualTo(200);
        assertThat(tagStatus(path, leader, change(copy, 1, 1), theirs)).isEqualTo(409);
        assertThat(file(path, token, copy).required("tags")).extracting(t -> t.asText()).containsExactly("我的");
        // 同一版本只允许一次提交，无论所有者还是团队负责人先获锁。
        var first = CompletableFuture.supplyAsync(() -> tagStatus(path, token, change(copy, 1, 1, "新")));
        int second = tagStatus(path, leader, change(copy, 1, 1, "修改"));
        assertThat(List.of(first.join(), second)).containsExactlyInAnyOrder(200, 409);
        assertThat(tagStatus(path, token, change(copy, 1, 2))).isEqualTo(200);
        assertThat(file(path, token, copy).required("tags")).isEmpty();
    }

    @Test
    @DisplayName("文件标签：拒绝非法表单、缺失版本、重复文件和目录")
    void libraryTagValidation() {
        User owner = ensureEmployee("it_tag_validation", "IT2203");
        String token = login(owner.getUsername(), "123456");
        String path = "/api/v1/library/p" + owner.getUserId();
        assertThat(upload(path, token, "one.txt", "正文", "tag", "a,b").path("_status").asInt()).isEqualTo(400);
        assertThat(upload(path, token, "two.txt", "正文", "tag", "a", "tag", "").path("_status").asInt()).isEqualTo(400);
        assertThat(upload(path, token, "three.txt", "正文", "category", "/").path("_status").asInt()).isEqualTo(400);
        assertThat(get(path, token).required("data")).isEmpty();
        String folder = post(path + "/folder?name=folder", null, token).required("data").asText();
        var directory = file(path, token, folder);
        assertThat(directory.required("tags")).isEmpty();
        assertThat(directory.has("tagVersion")).isFalse();
        assertThat(tagStatus(path, token, change(folder, 1, 0, "禁止"))).isEqualTo(400);
        String id = upload(path, token, "valid.txt", "正文", "parent", folder).required("data").asText();
        var change = change(id, 1, 0, "有效");
        assertThat(tagStatus(path, token)).isEqualTo(400);
        var oversized = IntStream.range(0, 61).mapToObj(i -> change("missing" + i, 1, 0)).toArray();
        assertThat(tagStatus(path, token, oversized)).isEqualTo(400);
        assertThat(tagStatus(path, token, change, change)).isEqualTo(400);
        assertThat(tagStatus(path, token, Map.of("id", id, "revision", 1, "tags", List.of()))).isEqualTo(400);
        assertThat(tagStatus(path, token, Map.of("id", id, "revision", 1, "tagVersion", 0))).isEqualTo(400);
        assertThat(tagStatus(path, token, Map.of("id", id, "revision", 1, "tagVersion", 0, "tags", List.of(42))))
                .isEqualTo(400);
        assertThat(file(path, token, id).required("tagVersion").asInt()).isZero();
    }

    @SuppressWarnings("unused")
    private List<String> unusedHelperForCompiler() {
        return List.of(HttpStatus.OK.toString());
    }

    private long countRecords(String deviceSn) {
        JsonNode res = get("/api/v1/attendance/records?page=1&size=1", login("admin", ADMIN_PASSWORD));
        assertThat(res.get("_status").asInt()).isEqualTo(200);
        return res.path("data").path("total").asLong();
    }
}
