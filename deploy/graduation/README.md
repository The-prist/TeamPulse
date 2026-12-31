# TeamPulse 毕业设计本机验证

## 随机密码的六角色演示

答辩时从本目录运行 `node showcase.mjs start`。使用 Node.js 22.12 及以上、本机 Linux 容器和 Compose V2，需提前准备下方的五个镜像、编译后的 app.jar、前端 dist 和两份校验过的权重。保留仓库的 `tests/library/acceptance.json`、`tests/library/docs`、`tests/ui/role-contract.mjs` 相对位置。此命令只使用本机镜像，入口是 [127.0.0.1:18186](http://127.0.0.1:18186/u/library)。它使用独立的 `tp_accept_demo` 项目和 `tp_qa_showcase` 库，原有 18086 验证环境可继续使用。

首次启动在本目录的 `.showcase/本机演示账号.txt` 写入六个演示账号。每个角色拥有 16 份合成个人文档、三个团队、三条日程和三篇日志。系统管理员和有权提交的用户会有三种补卡审批状态。选择“演示资料 → 星桥项目”中的项目需求、交付清单、测试结果，查看图谱后提问“青岚的测试关联编号及遗留问题”。也可选择“数据库课程”中的三份文件生成结课报告。

运行 `node showcase.mjs check` 检查就绪情况，运行 `node showcase.mjs stop` 停止专用服务并保留卷。重复启动不会重置资料和密码。请保留与数据卷配套的原目录。分发前排除 `.showcase/`、`.env`、日志和任何已生成的登录资料。首次初始化使用的合成样本及预设类别仅供演示与回归测试。

## 默认验证栈

默认验证保持内网隔离。需要演示登录天气时，可跟随[天气部署说明](../../docs/weather.md)加载离线城市库及独立天气网关。

仅使用本机专用数据库 tp_qa_graduation。端口 18086 绑定 IPv4 回环地址。后端、模型、MySQL 和 Redis 在内部网络，只有 Nginx 同时连接本机入口网络。应用禁用外部模型。模拟降级模式使用无效占位值和容器内拒绝连接的代理，绝不填写真实密钥。不需要云主机或 SSH。

## 首次启动

建议使用 x86-64 Linux 或 Docker Desktop Linux 容器，至少 4 个逻辑 CPU，Docker 可用内存建议超过 4 GiB。使用 Compose V2、Bash、OpenSSL、sha256sum。Windows 使用 Git Bash，Node 检查脚本默认使用 Program Files 下的 Git。检查脚本另需 Node.js 22.12 及以上。操作前进入本目录。

1. 若使用编译包，确认 app.jar 与 dist/index.html 存在。使用源码时先装 JDK 17、Maven 以及 Node.js，在 Docker 正常运行时执行 `bash prepare.sh`，脚本会运行后端测试并构建前端。
2. 本机已使用以下镜像时无需再下载或生成。在新机器首次准备镜像需要联网，运行以下命令。

```bash
source ./local-docker.sh || exit 1
docker pull mysql:8.0
docker pull redis:7-alpine
docker pull nginx:1.27-alpine
docker build -t teampulse-graduation/ocr:17 ./ocr
docker build -t teampulse-ai-stage/inference:3.22.5 ./inference
```

3. 本地模型版需要把 Qwen2.5-0.5B-Instruct Q4_K_M 和 bge-small-zh-v1.5 F16 的 GGUF 文件放在 weights/qwen.gguf、weights/bge.gguf。校验值见 weights.sha256。权重仅用于本地验证，不进 Git。纯文件模式可跳过模型镜像和权重。
4. 运行 `bash start.sh local`。访问 [本机入口](http://127.0.0.1:18086/u/library)。首次启动自动生成 .env。初始用户为 stageadmin，初始密码仅在本机 .env 的 STAGE_ADMIN_PASSWORD 行，首次手动改密后验证脚本也应使用更新的值。不要把配置打包分享。旧数据卷必须保留与之配套的 .env。缺少模型时用 `bash start.sh base`，可使用目录、文本、OCR、规则分类、图谱和原文摘录。

## 三轮复测

只允许在可丢弃的独立测试栈操作。下面的测试会写入合成台账与文件。每次切换模式前先停止该项目以免模型进程继续共享旧网络命名空间。请使用 start.sh 启动，不单独执行 compose start。脚本会重建该测试栈的容器，并从后端连通两个本地模型端口后才报告就绪。启动时会中断正在执行的请求，命名数据库卷和 .env 均保留。停止命令不删除卷。不要附加 -v。

```bash
source ./local-docker.sh || exit 1
docker compose -p teampulse-graduation -f compose.yaml -f models.yaml down
bash start.sh fallback
node --env-file=.env check.mjs
docker compose -p teampulse-graduation -f compose.yaml -f models.yaml -f offline.yaml stop
bash start.sh fallback
node --env-file=.env check.mjs
node --env-file=.env check.mjs
node --env-file=.env check-fallback.mjs
node check-limits.mjs
docker compose -p teampulse-graduation -f compose.yaml -f models.yaml -f offline.yaml down
bash start.sh local
```

check.mjs 校验单页路由、匿名拒绝、二级目录、上传、标签、下载、报告、PNG/JPEG 和扫描 PDF 的章节定位及异常图片。样本由 LocalOcrTest 生成。check-fallback.mjs 交错验证三次离线回退和三次直接选择本机模型。check-limits.mjs 核对容器健康、内存上限、独立峰值、CPU 亲和性、重启与 cgroup v2 的 OOM 计数。独立峰值之和不代表某一时刻的总用量。

在源码树的 tests/ui 安装测试依赖并准备 Edge。保持本机模型模式，在源码树的 deploy/graduation 中执行 `node verify-local.mjs /path/to/new-results`，三轮分别生成配对问答、16 份文件归类、32 次替换版本分类、匿名人工评审页以及浏览器回归结果。输出路径必须尚不存在。脚本只向本机 18086 发送合成业务请求。人工评审导出需要真实评阅者，不把脚本的操作模拟计入人工结论。完整的角色权限矩阵另按 tests/ui/README.md 在有六角色及对应账号的独立环境运行。

## 资源假设和限制

所有进程绑定同一组逻辑 CPU 0–3，Qwen 配额 2 核，语义服务 1 核。MySQL、Redis、Java、Nginx、Qwen、BGE 各限 768、96、768、64、816、272 MiB，合计 2784 MiB，容器不额外使用交换区。相对 3716 MiB 参考主机保留 932 MiB 给系统及其他进程。Docker Desktop 在另一台主机内核上运行，不能模拟云盘、带宽、历史数据量和其他租户负载。该配置只验证小样本串行演示，不能推出生产并发能力。

OCR 同时最多启动两个识别子进程。PDF 页面渲染和编码发生在申请该许可之前，未验证多用户并发扫描的内存上限。

## 局部恢复演练

在本目录仅对已装载合成数据的独立测试栈执行 `node restore-drill.mjs`。脚本核实本机 Docker 和指定 Compose 项目，使用容器内 mysqldump 创建全库一致性快照，导入同实例新建的随机数据库，对 library_ 表的 INSERT 数据按主键顺序比较 SHA-256。数据含二进制原件，明文快照仅在该容器的临时私有目录中短暂存在。每轮结束清理随机库和快照，重复三轮。不要在数据库迁移或维护时执行。中断时检查是否存在残留的 tp_restore_ 临时库。该操作无法替代加密异机备份、灾难恢复或应用切库测试。完整本机验收说明另见 tests/library/EXTRA.md。
