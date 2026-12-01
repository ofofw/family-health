# TASK-001 第六轮窄范围复核报告（review round 6，仅 CHG-005 规约变化的非影响性核实）

- 审查者：claude-sonnet-5-5，独立审查员（跨供应商，与主代理无关），只读审查
- 日期：2026-12-01 21:46（+08:00 时点复核完成）
- 范围：仅核实"CHG-005（规约工具加固 + 措辞同步）不改变 TASK-001 的契约、实现与测试期望"，使 TASK-001 证据可重绑到新 SPEC；不重复前几轮已通过项
- 输入：changes/005-symlink-and-tasks-keys.md、reviews/001-slice-readiness-5.md（同轮就绪审查）、reviews/001-implementation-5.md、当前工作区（基线 main@b6af126 + 未提交 CHG-005 改动）
- 输出：本报告（唯一写入）

## 1. 范围与方法

真仓库只读核对（digest 复算、`git diff b6af126` 范围清单、证据 JSON↔log 程序化核对、sha256 链、mtime 时序、门禁现状）；运行实验在 `/tmp/fh-rev6/apitest` 副本（tar 复制，services/api 与 tests/integration 的 node_modules 符号链接回真仓库，Node v24.22.3）。遵守 1 CPU / 961MB：**全部串行**，无并行测试进程。与同轮就绪审查（reviews/001-slice-readiness-5.md）共用副本基础设施但实验独立执行。

## 2. 逐项结论

### (1) 契约与实现零改动 — 通过

`git diff b6af126 --stat -- services tests specs/contracts` 为**空**（b6af126 即本次基线 HEAD；CHG-005 的 9 个改动文件无一在此范围内）；`git status --untracked-files=all` 确认三个目录下亦无未跟踪文件。即 `services/api/**`、`tests/integration/**`、`specs/contracts/openapi.json` 自 review-5 所审树以来逐字节未动——TASK-001 的契约语义、服务端实现、harness 断言与两个测试套件的期望均未变化。

### (2) 证据已按新 SPEC 重生成且自洽 — 通过

- `evidence/task-001-{contract,integration}.json`：`spec_digest` = `65e2ef64…06f5`（新 SPEC，与真仓库 `--digest` 复算值逐字一致）；`code_digest` = `268fc33a…13c0` 不变（与 `--code-digest TASK-001` 复算一致；就绪审查第 (3) 节已证新旧实现在无链接树上摘要逐字节相同，故该值语义连续）。
- log 自洽：contract log 24 行，首行 `$ cd services/api && npm run build && npm run test:contract` 与 JSON command 逐字一致，`ℹ tests 4 / pass 4 / fail 0`，尾行 `exit_code=0`；integration log 首行与 command 一致，`ℹ tests 14 / pass 14 / fail 0 / cancelled 0`，尾行 `exit_code=0`。
- sha256 链：`sha256(specs/contracts/openapi.json)` = `6c46f349…` = `contract.generated.json.sourceSha256` = contract log 回显——链完整，生成物新鲜。
- 时间线：tools/check_specs.py 21:25:05 → changes/005 21:26:13 → contract 证据 21:26:27（log/json 相差 20ms，JSON timestamp `13:26:27+00:00` = 21:26:27 CST 一致）→ integration 21:26:37（`13:26:37+00:00` 一致）——先改检查器、后按最终树重生成，顺序合理。

### (3) 副本实跑全绿、生成物可重复 — 通过

`/tmp/fh-rev6/apitest` 副本内（依赖由 package-lock 锁定、node_modules 符号链接共享真仓库）：

- `cd services/api && npm test`（= build + test:contract + test:integration）：build exit 0，**contract 4/4 pass**，**integration 14/14 pass**（真实 PostgreSQL，随机端口，含 AC-011 并发锁等待与 AC-012 注入失败触发器真实日志），总 exit 0。
- 副本重新 build 后 `src/http/contract.generated.json` 与 `dist/http/app.js` 与真仓库对应文件 **`cmp` 逐字节一致**——可重复生成、无手改，佐证入库生成物新鲜。
- 副本内 contract 套件的新鲜度用例（"重新生成与入库文件逐字节一致，sourceSha256 与 openapi.json 一致"）通过。
- 测试后 `tests/integration/.data` 无残留（随测随删），不会污染代码摘要。

### (4) 新规约不改变 TASK-001 期望行为 — 论证成立

1. **零改动证明**（(1) 节）：CHG-005 触及面为 tools/check_specs.py、tools/tests、三处措辞与证据绑定值；契约/实现/测试三 目录逐字节未动。
2. **无耦合**：grep 确认 services/api 与 tests/integration 无任何对 check_specs 的引用——规约门禁与产品测试是两个独立层，前者变化不进入后者的期望或断言。
3. **摘要连续性**：同轮就绪审查实证"无符号链接的树上新旧 `code_digest` 逐字节相同"，TASK-001 范围摘要仍为 `268fc33a…`——证据的代码绑定值无需重新计算，绑定语义不变。
4. **新门禁规则对 TASK-001 的影响面**：符号链接拒绝只在清单含链接时触发（真仓库当前零符号链接，`find -type l` 核实）；tasks.json 结构钉住对现行 tasks.json（12 个合法键，无未知键、无缺字段）零影响。两者均为"新增响亮失败条件"，不放松任何既有期望。
5. 检查器自测新增 4 项全部针对门禁自身，不触及产品行为。

### (5) 门禁与待收尾状态 — 与就绪审查记录一致

真仓库门禁恰 2 红（`SLC-001 ready审查缺失或过期`、`TASK-001 证据规约快照过期`——后者即 review-5.json 尚绑旧 SPEC）；自测 32 项恰 2 失败。contract/integration 两份证据已绑新 SPEC 并通过门禁摘要校验。待收尾序列（就绪记录重绑、review-6 证据替换 review-5 引用、baseline-check 重跑、changes/005 两栏填写）不影响本 verdict。

## 3. Findings

| ID | severity | blocking | status | 一句话 | evidence / 建议 |
|---|---|---|---|---|---|
| IR6I-01 | info | 否 | open | specs/tasks.json 的 TASK-001 note 仍载"绑定 SPEC 1725eccf…""五轮审查""IR4-03 延后至 CHG-005 加固"等旧时点信息；note 为运行态、不影响两摘要与门禁，但重绑批次应同步为本次值与六轮结论，避免与 evidence 脱节 | 重绑同批更新 note 文本（约定俗成的收尾步骤，无门禁缺口） |
| IR6I-02 | info | 否 | open | evidence/README.md（CHG-005 版）仍写"当前有效、被 TASK-001 引用的是 task-001-review-5"——review-6 证据出具并替换引用后该句即过时；review-5 原样保留仅追溯的安排与 changes/005 记载一致 | 收尾批次随 review-6 证据入列一并改写该句；仅文字同步 |

无其他发现：未发现断言削弱、记录失实或证据链断裂；本轮无任何 blocking 项。

## 4. Verdict

CHG-005 对 TASK-001 的**非影响性**成立：契约、实现、测试三目录自 review-5 所审提交以来零改动；两份实现证据已绑新 SPEC 且 code_digest 不变（新旧实现在无链接树上逐字节等价）、log/时间线/sha256 链全部自洽；副本实跑 build + 4/4 + 14/14 全绿、生成物逐字节可重复；新门禁规则（符号链接拒绝、tasks.json 结构固定）对现行树零触发、对 TASK-001 期望行为零改变。TASK-001 证据可安全重绑到 SPEC `65e2ef64…`（由主代理按收尾序列执行）。

**verdict = ready**。仓库仍处于已记录的待收尾状态（门禁 2 红 + 自测 2 红 + 重绑序列未执行），该序列不影响本 verdict。

## 5. 审查者限制（如实声明）

- 只读审查：真仓库内唯一写入为本报告；未新建任何 evidence 文件（review-6 证据应由实现者据本报告生成）；未执行重绑。
- 运行实验在 /tmp 副本完成；副本 node_modules 符号链接共享真仓库依赖（与历轮相同），依赖一致性由 package-lock 与生成物/dist 逐字节比对佐证。
- 集成稳定性基于本轮 1 次 `npm test`（14/14）+ 证据自身 1 次（14/14）；历轮已证 5 连跑稳定，本轮按窄范围不再重复多次连跑。
- 未重新评审 openapi 语义质量、真实登录（DEC-005）、真机验收（均前几轮覆盖且本轮零改动）；未重跑 verify-toolchain.mjs。
- 自我认证边界（IR3-07）仍在：本报告的摘要值依赖外部一行命令核验（`python3 tools/check_specs.py --digest / --code-digest TASK-001`）。

**最终 verdict：ready**

本轮复核冻结值：SPEC=`65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5`；TASK-001 范围代码摘要=`268fc33a97699643ee4be4cf7c223fe722f56a188cfddcb74a0bcf25f54413c0`（TASK_DEFINITIONS=`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`，未变；全量代码摘要=`571babe1f8449c65dff71f2d018b97c741341b9846c5d8e1cd0f7a157c0bd4a4`）。
