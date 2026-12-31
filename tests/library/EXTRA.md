# 补充验收与复核

仅在有权写入的本地废弃测试库上执行。以仓库根目录为工作目录，设置 TP_TEST_UI 为该实例的本机地址，TEST_DB_NAME 为对应 tp_qa 开头的独立数据库名。先核实实际服务连接的数据库。测试创建随机账号和合成文件。请勿指向演示或线上服务。各输出目标使用尚不存在的路径。

## 并发与复杂文档

安装 python-docx、reportlab 后运行以下两条命令。每轮先核对三份原件下载内容及四处定位，再以同一用户的 1、4、8 个并发客户端分别检索，每个客户端串行发起 12 次请求。按每轮、每档独立计算最近秩百分位数，保留全部耗时。测试只反映小样本的正文搜索，不代表多用户写入、模型并发容量或线上延时。

```
python tests/library/complex-fixtures.py fixtures
node tests/library/parallel-read.mjs fixtures load.json
```

## 默认归类与模型建议

使用 `python tests/library/profiles.py` 可在离线状态复算三组参考材料的留组验证。旧字段 `rule` 和 `ruleMatched` 表示上传后的默认归类及命中数。当前版本包含文体线索和按正文特征计算的样本分类器。模型建议和模拟补充策略分别计分，参见[正文归类](../../docs/正文归类.md)。

## 补充语料

运行 `node tests/library/transfer.mjs transfer-results.json`。transfer.json 是独立于主验收集的合成样本，含 14 份材料、10 道有答案问题与 2 道无答案问题。按题计算前三份不同来源精确率与召回率，再做宏平均。空来源正题计零，无答案问题单独报告空来源数。只测检索，关闭生成，不能据此评价语言模型。若修改算法时查看过该组材料，后续应当将其列为回归集。

## 两位评阅人核对问答

```
node tests/library/compare-blind.mjs acceptance.json review-qa.html key.json
node tests/library/score-blind.mjs key.json reviewer-a.json reviewer-b.json
```

第一条命令使用同一轮的验收结果，随机化问题和 A/B 顺序。只把同一份 review-qa.html 发给两位独立评阅人，保留 key.json。确认两人分别完成后再用第二条命令汇总。每一项按 0 至 2 分评分，报告两个模式的分项均分及完全一致的分项占比。分歧列表按题目标识、模式和指标定位，保留两人原始分数。不同表单、同一提交或缺项会拒绝汇总。提交编号无法证明评分人身份。不要把自动回放产生的模拟评分作为人工样本。
