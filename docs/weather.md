# 登录页天气

登录页默认按访问者的公网出口估算城市。移动网络、VPN、代理、企业网关和 IP 数据库的误差都可能让城市与实际位置不同。登录卡上点击地点，搜索省市区并确认。浏览器会记住选择，点击「恢复自动定位」清除。模拟天气仅用于预览，退出预览即可恢复。

## 读懂显示结果

| 卡片显示 | 数据含义 |
| --- | --- |
| IP 估算 | 服务端用离线库推断城市，浏览器无需授予定位权限 |
| 手动选择 | 使用所选行政区的代表点，跳过 IP 查询 |
| 全市天气 | 所选区县暂缺独立坐标，显示所属城市的天气 |
| 缓存 | 更新失败，沿用不足一小时的气象数据，保留原时间 |
| 定位失败 | 当前出口无法匹配城市，可手动选城 |
| 暂无天气 | 天气数据不可用。可重试，登录仍然可用 |

卡片时间是气象数据的北京时间。[Open-Meteo 当前天气](https://open-meteo.com/en/docs)使用模型数据，并非街道级实测值。天空的太阳、月亮和时段沿用北京时间。网络异常时背景可能显示默认天空，默认天空不代表天气状况。

## 毕设环境启用

1. 按[毕业设计部署说明](../deploy/graduation/README.md)准备应用构建产物、环境文件及镜像。默认启动仍保持离线验证模式。
2. 从 [DB-IP City Lite](https://db-ip.com/db/download/ip-to-city-lite) 下载 **MMDB** 压缩包，核对下载页公布的校验值。解压后将文件命名为 `deploy/graduation/weather/city.mmdb`。留在部署机器上，无需提交 Git。确保后端容器用户可读。
3. 在 `deploy/graduation` 目录执行下列命令。使用本地大模型时将最后一行的 `base` 改为 `local`。启动脚本会重建该验证项目的容器，保留具名数据卷。

```bash
docker compose -f compose.yaml -f weather.yaml config --quiet
TP_GRAD_WEATHER=1 bash start.sh base
```

通过 `http://127.0.0.1:18086/login` 访问本机时，回环或私网地址通常无法匹配公网城市。可先选城验证。服务器上的受控入口必须覆盖传入的 `X-Real-IP`，使用与访客直接相连的代理获取地址。对外只暴露入口，不发布后端和天气网关端口。若还有 CDN 或上游代理，需要在入口正确配置可信来源，否则看到的可能是代理城市。

已部署的独立 Compose 工程可在已有的 `-f` 参数后追加 `-f weather.yaml`，保留原项目名、工作目录、数据库卷和其他覆盖文件。切换时一并重建共享后端网络的模型服务，检查健康后重载前端 Nginx。移除天气覆盖时先停该项目的天气网关，再使用原配置重建后端及共享其网络的服务。无需重建数据库或删除卷。

离线库按月发布。更新时先验证新版，将原文件另存为备份，替换文件并重建使用该挂载的容器。仅覆盖目录中的文件无法自动更新已打开的内存映射。库文件损坏时自动定位会不可用，手动选择仍可用。

## 数据流与排查

- `GET /api/v1/public/sky-context` 返回当前请求的地点、气象信息和来源，响应要求 `private, no-store`。传入 `province`、`city` 和可选的 `district` 可指定地点。`GET /api/v1/public/regions` 返回地区树。
- `TPP_SKY_CITY_DB` 指向本地离线库。只有显式启用 `TPP_SKY_TRUST_PROXY=true` 且直接连接来自内网或回环时才采纳代理重写的单个 IP。天气查询不写入访客 IP，不调用外部 IP 查询服务。登录风控等其他功能按原规则处理访问地址。
- `TPP_SKY_GATEWAY=true` 使后端只向内部 `weather-egress:8080` 请求天气。该服务仅接受限定格式的经纬度，使用固定的 HTTPS 上游和气象参数，不转发访客请求头。国内地点优先使用城市或行政区中心，其余使用取整到 0.1 度的坐标。开发环境未启用网关时由后端直接访问固定的 Open-Meteo 地址。
- `source` 为 `ip`、`manual` 或 `fallback`，`scope` 为 `city` 或 `district`。`weatherStatus` 为 `current`、`stale` 或 `unavailable`。`observedAt` 表示气象数据时间，`updatedAt` 表示服务获取时间。缺失数据时不填充虚构天气。`reason` 区分 `location_unavailable`、`unknown_area` 和 `weather_unavailable`。
- 同一坐标合并并发查询，成功缓存 10 分钟，失败冷却 5 秒。前台页面每 10 分钟刷新，重新可见且数据超过 5 分钟或已过期时补取。暂时性错误或缓存结果在 10 秒后自动补试一次。切换城市、离开页面时，旧请求不会覆盖新结果。
- 网关健康检查仅检查进程。验收时还应请求手动城市并检查时间、温度与来源。若无法获取，检查网关所在网络、DNS、系统时间、TLS 和服务额度。网关限制每分钟 6 次上游请求，允许短时突发。项目用于教学演示，扩大使用前核对 [Open-Meteo 使用条款与署名要求](https://open-meteo.com/en/terms)。

## 复核

后端在 `backend` 目录运行 `mvn -Dtest=SkyContextServiceTest test`。设置环境变量 `TP_TEST_MMDB` 指向离线库绝对路径后，启用真实 IPv4 和 IPv6 样本测试。离线库会更新，若公网样本归属变化，需复核测试预期。

从项目根目录运行下面的浏览器用例，需要项目的 Playwright 依赖和 Edge。前两项使用测试数据。最后一项对已启用天气的公网站点进行只读验证，要求运行环境有可识别的公网出口，不打印访客位置。

```bash
BASE=http://127.0.0.1:18086 node tests/ui/weather-source.mjs
BASE=http://127.0.0.1:18086 node tests/ui/login-weather.mjs ../sky-check
BASE=https://your-domain.example node tests/ui/weather-source.mjs --live
```

## 数据来源与构建

- IP 估算使用 [DB-IP City Lite](https://db-ip.com/db/download/ip-to-city-lite)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。天气数据来自 [Open-Meteo](https://open-meteo.com/)，登录卡提供两项服务的来源链接。
- 坐标来自 [geo-region-coords 的 coords.txt](https://github.com/pyecharts/geo-region-coords/blob/7b8357021d43201689cdf8c1d55e704d49485c9c/coords.txt)，附[许可文本](weather-data/geo-region-coords.LICENSE.txt)。区划简称及拼音来自 [AreaCity 的 ok_data_level3.csv](https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov/blob/c6c6e35bea3066d674efe2cded189dc57a86e7d8/src/采集到的数据/ok_data_level3.csv)，附[许可文本](weather-data/AreaCity.LICENSE.txt)。
- 部分缺失或异常的中心点参考 DataV 的[吉林](https://geo.datav.aliyun.com/areas_v3/bound/220000_full.json)、[湖北](https://geo.datav.aliyun.com/areas_v3/bound/420000_full.json)、[新疆](https://geo.datav.aliyun.com/areas_v3/bound/650000_full.json)公开行政区资料。另两处近似中心参考 [OpenStreetMap 节点一](https://www.openstreetmap.org/node/7444759644)和[节点二](https://www.openstreetmap.org/node/10569905307)，© [OpenStreetMap 贡献者，ODbL](https://www.openstreetmap.org/copyright)。
- 将上述两个 MIT 数据文件分别保存为 `coords.txt` 与 `area3.csv`，保留原始字节。从项目根目录运行 `python tools/build-weather-centres.py 输入目录`。脚本核对两个文件的 SHA-256，按项目已有的区划代码生成 `sky-centres.tsv`。代表点保留两位小数。当前 3,056 条可选区划路径中有 253 条沿用所属城市坐标。
