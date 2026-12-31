# TeamPulse 本机全流程验收

`verify-build.mjs` 启动临时端口，加载前端正式构建并代理到本机验证后端。测试使用 Playwright 和系统 Edge，覆盖页面渲染、操作后的回读、权限、业务规则和异常反馈。只需查看接口清单时，在仓库根目录执行 `node tests/ui/verify-build.mjs --list`。

> **只能连接独立、可丢弃的本机数据库和文件存储。** 用例会注册、修改和删除测试账号，创建团队、设备和考勤，生成数百条数据，上传文件并调用模型。部分样本和审计记录会保留。禁止连接生产、共享演示环境或外部付费服务。先核对后端进程所用数据库、上传路径和模型地址。环境变量中的库名无法单独证明目标进程连接了该库。

## 准备

1. 安装能运行当前前端的 Node.js、Edge、MySQL 客户端（`mysql.exe` 在 PATH）以及项目的前端和测试依赖。在 `frontend` 与 `tests/ui` 分别执行 `npm install`，然后在 `frontend` 执行 `npm run build`。后端单独使用 JDK 17、Maven 和 Docker，执行 `mvn package` 运行含 MySQL Testcontainers 的测试。
2. 将有合成演示数据的本机验证库复制到独立的 `tp_qa...` 库，使用独立工作目录启动对应的 `verify` 后端。测试使用本机 MySQL 的 13397 端口、root 测试用户和编号 2 的部门。保留验证环境的本地注册、OCR、语义检索和大模型服务。停用真实设备、MQTT 和外部通知。
3. 在当前终端预先注入 `TEST_DB_PASS` 以及下表七组账号的 `_USER` 和 `_PASS` 环境变量。例如管理员使用 `ADMIN_USER` 与 `ADMIN_PASS`。请勿将口令写入源码、截图或报告。

| 前缀 | 账号条件 |
|---|---|
| ADMIN | 系统管理员，有演示审批和评论记录 |
| HR | 人事专员 |
| MANAGER | 部门经理 |
| LEAD | 团队负责人，至少负责一个有排期的团队 |
| EMP | 普通员工 |
| AUDIT | 审计专员 |
| DEMO | 文件空间演示员工，已绑定工号，有演示资料 |

## 三轮运行

在仓库根目录用 PowerShell 执行。将地址与库名换成已核对的本机测试副本。每轮使用新目录，重跑时也要更换目录。运行过程中不要重新构建前端或切换后端。

```powershell
$env:TEST_DB_NAME = 'tp_qa_example'
$env:TP_TEST_BACKEND = 'http://127.0.0.1:19191'
$release = Get-Date -Format 'yyyyMMdd-HHmmss'
foreach ($n in 1, 2, 3) {
    $env:ROUND = "$n"
    node tests/ui/verify-build.mjs frontend/dist "../qa-$release-$n" --full
    if ($LASTEXITCODE -ne 0) { throw "第 $n 轮未通过，检查 results.json 和控制台" }
}
```

权限页分别以 1366×820 浅色、390×844 深色和 820×924 浅色运行。各专项有独立尺寸和触摸场景。单独复现时可把 `--full` 换为一个或多个测试路径，例如 `tests/ui/permissions.mjs tests/ui/phone-nav.mjs`。全量运行启用模型和对比度断言。登录背景的自然计时另在新目录运行 `tests/ui/login-weather.mjs`，并先设 `TP_WEATHER_TIMED=1`，结束后移除此变量。

## 变更后的业务回归

完整命令包含 40 个测试组。以下十组与其他流程共用同一个临时代理。每组独立创建资料，按界面、请求、服务端回读分别核实。测试部门需包含经理和负责人所在部门，以及一个与两人不同的部门。详情检查使用现有 Edge 与测试依赖。不要并行修改同一批测试对象。

使用独立 Docker Compose 验证库时，可设置 `TP_TEST_DB_CONTAINER` 为 `tp_accept_1231-mysql-1` 这类测试容器名，另设 `TEST_DB_NAME` 和 `TEST_DB_PASS`。权限回读会先核对容器所属的 Compose 项目和初始化数据库名。未指定容器时沿用本机 MySQL 客户端。禁止将写入测试指向演示库或线上环境。

`tests/library/direct-facts.mjs` 上传合成资料，依次核对关键词、混合检索、图谱辅助和本地模型辅助问答。检查答案逐行对应原文、文件版本、片段和定位信息，并检查缺项或失效时的空结果。结果保存在 `direct-facts.json`。

| 脚本 | 重点 | 证据目录 |
|---|---|---|
| punch-identity.mjs | 工号更改后的同秒手工打卡、审批、HTTP 设备打卡、相同报文、三路并发和日汇总 | punch-identity |
| ../api/makeup-concurrency.mjs | 同一员工同一时刻的并发补卡申请只能保留一条待审批。驳回可重提，其他时刻和其他员工互不影响 | makeup-concurrency |
| scope-controls.mjs | 经理、负责人、审计用户从看板打开共享日程，核对状态操作、禁止删除和按部门选历史评论人 | scope-controls |
| comment-thread.mjs | 外部门回复的删除权限、原评论移除后的回复关系、刷新回读及长文本排版 | comment-thread |
| detail-experience.mjs | 七个详情页的深浅主题、可测文字、控件标注、容器宽度及回复表单 | detail-experience |
| folder-destination.mjs | 无效链接、刷新失败、目录改名及移动、确认后的并发目录变化、刷新和重新确认 | folder-destination |
| preview-refresh.mjs | 助手保存并自动刷新后，下载原始文件，检查改名、替换、移动、移除及同名新文件 | preview-refresh |
| attendance-recovery.mjs | 旧角色缓存、绑定工号、个人资料与考勤加载重试、补卡提交失败后的时间、类型、原因和网络提示。重试后核对只有一条申请，再核对审批结果和备注。检查 320、390 和 1366 像素下的实际点击、触摸及文字对比度 | attendance-recovery |
| library-tag-api.mjs | 同正文文件加标签前后的关键词和语义命中、原文引用、批量冲突、只读权限、团队副本、版本和回收站 | library-tag-api |
| library-tag-ui.mjs | Edge 快速上传和目录导入、本地提取与主动采用、批量修改、标签交集、助手范围及图谱原文 | library-tag-ui |

单独复验两组标签脚本时，仍需上述独立库、`TEST_DB_PASS`、`ADMIN` 和 `MANAGER` 的测试账号、两个部门、本机 BGE 与 Edge。`ROUND` 为 1、2、3 时，标签界面分别使用 1280×800 浅色、390×844 深色和 320×568 浅色，后两轮启用触摸。两组在各自的 `checks.json` 中只保存核验项名称、轮次、尺寸或数量。命令和预期结果见[文件标签与检索](../../docs/文件标签与检索.md)。

`folder-destination.mjs` 在浏览器发出建目录请求后暂缓该请求，再由另一位成员修改上级目录，最后放行原请求。冲突必须返回 409，读取团队目录须确认没有新增文件夹。只有重新加载并再次确认后才会写入。旧调用的空体和空对象也会被检查。

## 模型与评测

本地模型服务需使用本版 `tools/local-model/server.mjs`，加载与项目一致的 Qwen2.5 模型。服务默认绑定 `127.0.0.1:18992`，可用 `TP_LLM_PORT` 配置隔离服务端口，同时修改验证后端的 `LIBRARY_LLM_URL`。单个模型顺序处理完整对话，运行中和排队中的请求合计最多 4 个。过载会明确提示稍后重试。

全量用例还包括模型队列故障恢复、三个独立账号的串行与并发分类、16 份固定文档和 10 个问题的图谱开关对照。`scores.json` 是对照集自动评分，`acceptance.json` 含合成资料和原文引用。`review.html` 在离线浏览器中验证标注、复核和导出流程，模拟操作结果随临时上下文销毁。正式人工标注仍需独立完成。

## 如何读结果

- `permissions.json` 包含访客和六种角色访问页面的实际去向、按钮状态、受控请求与权限集合。访问受限页面后按设计回到工作台属于通过。正常进入页面后出现未预期的无权响应则判失败。
- `phone.json`、`business.json`、`weather/weather.json` 分别记录快捷入口、业务断言完成时的累计请求数和天气场景。截图仅供本机复核，分享前另行检查个人信息。
- `role-actions.json` 为 6 种角色各 12 类管理和考勤操作的实际状态，包含保存后的回读检查。`category-check.json` 为独立合成分类样本的预测，只计量匹配数，不将模型误判排除出报告。
- `controllers.json` 从当前 Java 控制器提取方法和路径模板。`results.json` 记录每组退出码、耗时和代理观测的 HTTP 状态。`coverage.json` 仅合并通过组的响应。所有组均须通过，每个接口都须有成功响应，唯一例外是滑块验证接口仅检查无效输入。未识别的接口也会阻止通过。
- HTTP 成功只说明接口被调用。具体业务结果由用例断言。错误恢复用例会主动模拟断网或失败，权限用例也会验证预期拒绝。对比度脚本抽查可测的实色文字，不能代替人工无障碍检查。Edge 模拟触摸和尺寸不能替代真机键盘、设备通信、其他浏览器与人工完成滑块。
- 旧的 `smoke.mjs` 仅用于历史兼容，未纳入本机全流程命令。
