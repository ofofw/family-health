# TASK-004 实现独立审查 · 第二轮（增量：第一轮非阻断项修复 b9d57e4 + 证据重绑 852056a）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理；未读实现者对话，按增量范围只读审查） |
| 日期 | 2026-12-04 |
| HEAD | 852056a（852056afdccade1b289bf4b3b8e2a154d5774bab）；受跟踪文件无改动；被审增量 = `git diff d7a2111 b9d57e4`（代码侧：services/api/README.md、src/http/review.ts 头注释 +2 行、tests/integration/slc002-review.test.mjs 新用例 +45 行）+ 852056a 证据重绑 |
| SPEC_SHA256 | 6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7（未变，无规约批次） |
| TASK_DEFINITIONS_SHA256 | 762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd（未变 → TASK-004 定义字段未变） |
| TASK-004 CODE | 1b8ab15ce5e363459aecf99c859d1761e70a03d0bb9144616c7b2702c0847576（与 TASK-001/003 同 allowed_paths 同值；第一轮 50357b6a…、CHG-007 时 fc390c6a…） |
| 命令与输出 | 全文见 [evidence/task-004-review-2.log](../evidence/task-004-review-2.log)（与 TASK-003 第三轮、TASK-001 第十轮共用） |
| 结论 | **verdict: ready**（0 阻断；上轮 4 条：3 条 resolved、1 条 open info 维持；本轮新增 1 条 info IR4-04） |

## A. 范围与摘要 —— 通过

- `git diff 4573c46 b9d57e4 --stat` 共 31 文件：代码文件 16 个全部位于 allowed_paths（`services/api/` 14 + `tests/integration/` 3，其中 services/api/README.md 属 allowed_paths 内）；其余为 evidence/ 簿记（13 文件）与 specs/tasks.json，对应披露的 52be7f4/b9d57e4 提交，无越界代码文件。
- 生成物 `git diff d20c0db b9d57e4 -- services/api/src/http/contract.generated.json` 为空——自 d20c0db 起逐字节未变（本任务无契约改动）。
- `git diff b9d57e4 852056a --stat` 只含 `evidence/`、`reviews/004-implementation.md`、`specs/tasks.json`（后者仅 TASK-004 note 一行，定义字段未动）；三项摘要复算一致（SPEC/TASKDEF 未变、CODE=1b8ab15c…），TASKDEF 未变即 TASK-004 定义字段未变。

## B. 三项修复核实 —— 全部属实

### B.1 IR4T-01（INV-007 用例）—— resolved，两组变异证明钉住

新用例位于 `tests/integration/slc002-review.test.mjs:777-820`（AC-115 之后、AC-116 之前），直查 `duplicate_links` 表断言：删除重复资料或主资料后关联行消失、对方恢复独立且 version+1（含精确版本链：关联 +1、删除解除再 +1）、恢复后不复活关联、两份重新互为候选。被钉代码为 `http/documents.ts:426-433`（deleteDocument 事务内 `obs.dissolveDuplicateLink` + 对方 version+1）与 `db/observations.ts:235-243`（删行 + 清镜像）。

变异验证（/tmp/fh-rev-r2 副本 @ b9d57e4，每次先 build 后跑，控制组带两头）：

| 组 | 改动 | 预期 | 实际 |
|---|---|---|---|
| MUT-A | deleteDocument 不再调用 `dissolveDuplicateLink`（`const link = null as Awaited<ReturnType<…>>`） | 用例红 | ✔ 红：`AssertionError: 关联行已删除`（test:790，actual=[{p,d}] 关联行仍在）；build exit 0、测试 exit 1 |
| MUT-B | 保留调用、仅删对方 version+1 块体 | 用例红 | ✔ 红：`AssertionError: 主资料因关联解除 version+1`（test:792，actual 2 / expected 3） |
| 控制组 | 未改动（前后各一次） | 绿 | ✔ 两次均 pass 1 / fail 0；还原后 git status 干净 |

诚实记录：MUT-A 前两次写法（`const link = null`、`ReturnType` 未加 `Awaited`）因 tsc TS2339/TS2352 构建失败而未产出有效红（第二次的测试日志来自旧 dist，作废），第三次写法构建成功后变红——有效结论以第三次为准。

### B.2 IR4-03（review.ts 头注释）—— resolved

新增注释（review.ts:4-5）明确「代码里幂等占键位于对象锁定之前：新键遇不可见对象时整笔回滚、不占键；同键重放只回放该账号自己的原响应，之后仍核验对象存在：记录已清除 → 404；回收站资料按通用重放规则返回原响应」。逐处理器核对：claimIdempotency（:64/:94/:136/:173/:247）确实先于 lockActiveDocument（:70/:100/:142/:182/:256），注释与代码位序一致；重放分支先 `getVisibleDocument`（已清除 → 404）再回放缓存。与切片 002 第 25/29 行的通用规则（重放返回原响应、仍验证资格与记录未被清除）逐字一致，且未把第 37 行 completeUpload 的明文例外（已删除或已清除 → 404）扩大到操作 11–17——不矛盾。

### B.3 IR4-01（README 同步）—— resolved，无过度声明

逐句与代码核对：npm test 描述（slc001 + slc002 + slc002-review 串行）与两份 package.json 一致；模块清单 review.ts/shared.ts/db/observations.ts/db/recognition.ts/recognition/* 全部存在且描述相符；迁移 v3 三张表与约束（recognition_tasks 同资料同版本进行中唯一索引、observations 状态 check 固化、duplicate_links 双侧唯一）与 migrations.ts v3 SQL 逐项一致；识别核对段的独立计版本/conflict.resource 区分、批量确认整批原子、补录 confidence=null、dismissed 不出现在结果集（`status <> 'dismissed'`，observations.ts:84）、撤销/删除任一侧解除关联并给对方 version+1，均与代码一致；集成测试段落覆盖面与「不代表真实 OCR 识别质量」边界如实；执行器单进程假设已写明（与 executor.ts 注释同义）。未发现过度声明。

## D. 证据重绑核对 —— 通过

- 六份重绑 JSON（TASK-001/003/004 × contract/integration）十一字段齐全；spec_digest=6f0bffd4…、code_digest=1b8ab15c…（与复算一致）；exit_code=0；timestamp=2026-12-04T21:09:57+08:00（六份相同、带时区）；output_path 均存在；cases 与 tasks.json 一致。
- 日志与 note 一致：契约 4/4（`ℹ pass 4`）、集成 40/40（`ℹ pass 40`），40 个用例标题 = slc001 14 + slc002 11 + slc002-review 15；四个 TASK-001/003 note 尾段的重绑句（与 TASK-004 同一次运行、操作 1–10 行为断言未变、新增 15 项 = 操作 11–17 与 INV-007、审查记录另行换绑）经核实属实：slc001/slc002 测试文件 `git diff d20c0db b9d57e4` 为空，复跑 25/25 通过。
- environment 文案如实：`/tmp/fh-clean` 只读核验 HEAD=b9d57e4、git status 干净、最后提交 21:08:02 先于证据 timestamp 21:09:57；日志内证 pg_ctl 路径在 /tmp/fh-clean 下、build 行 `source 4053883bcf0c…` = 实算 sha256(openapi.json)；「构建后生成物逐字节未变」在本审查员副本中独立复现（构建 + 全部测试后 git status 干净）。
- 第一轮记录 `task-004-review.json` 绑 d7a2111 的 50357b6a…，note 写明「自 b9d57e4 起仅作追溯；当前有效记录以 tasks.json 引用为准」——「仅作追溯」如实；IR4-02 状态 open 如实。
- evidence/README.md 三段与 specs/tasks.json TASK-004 note：重绑数字（4/4、40/40、15 项 + INV-007）、IR4-02 open、审查记录待换绑均如实，39/39 旧绑注明见 git 历史，无过度声明。

## E. 独立复跑 —— 一致

按硬边界步骤：`git clone → /tmp/fh-rev-r2 @ b9d57e4`、`tests/integration` 与 `services/api` 各 `npm ci`、`npm run build && npm run test:contract && npm run test:integration`。结果：build exit 0、契约 4/4、集成 40/40、`INTEGRATION_EXIT=0`（59.3s）；40 个用例标题（去掉耗时）与 `evidence/task-004-integration.log` 逐条 diff 为空；副本 git status 全程干净（生成物逐字节未变的独立复现）。

## F. 累计 findings（本轮状态）

| id | severity | blocking | status | title | disposition | review_rounds |
|---|---|---|---|---|---|---|
| IR4-01 | low | 否 | **resolved**（本轮核实） | services/api/README.md 未随实现提交更新 | b9d57e4 已同步（npm test、模块清单、迁移 v3、集成测试段落、单进程假设）；本轮逐句与代码核对一致，无过度声明 | 1,2 |
| IR4-02 | info | 否 | **open（维持）** | 操作 11–14 幂等重放在回收站资料上回放原响应、记录清除后 404；规约对操作 11–17 未明文 | 头注释如实记载该读法、与切片通用规则一致、completeUpload 例外未被扩大；记录/README/tasks.json 三处状态一致，留作下批规约改动的澄清候选 | 1,2 |
| IR4-03 | info | 否 | **resolved**（本轮核实） | review.ts 头注释与代码位序不一致 | b9d57e4 注释已对齐（占键先于锁定、回滚说明、回收站重放读法）；本轮逐处理器核对位序一致，与切片无矛盾 | 1,2 |
| IR4T-01 | low | 否 | **resolved**（本轮核实） | 「删除解除已确认重复关联并给对方 version+1」无用例钉住 | b9d57e4 补 INV-007 用例；本轮 MUT-A/MUT-B 双变异变红、控制组复绿，两个规约点均被真实钉住 | 1,2 |
| IR4-04（新） | info | 否 | open | 解析器统一改变操作 1–10 对契约外输入的角落行为 | `removeAllContentTypeParsers()` + 空体→undefined 使（a）text/plain 等非 JSON Content-Type 携带有效 JSON 体时按 JSON 解析（此前 body 为字符串 → 422 body invalid，带键时甚至 201→对照 422）、（b）DELETE + Content-Type: application/json + 空体按无请求体继续（此前 400）。双版本探针实证（d20c0db vs b9d57e4 各 16 种请求形状，13 种一致、3 种差异如上）。改动与 app.ts 内注释声明的意图一致（该意图 d20c0db 旧注释已有，本提交使实现真正一致）；契约合规客户端行为零变化（复跑 40/40，含 25 个操作 1–10 用例）；流式 completeUpload 与 413 兜底不受影响。建议：下次触碰 tests/integration 时为这两处新语义各补一条断言，把有意行为钉住 | 2 |

无阻断项：未发现假 PASS/假证据（40/40 独立复得、六份 JSON 与日志内证互证、/tmp/fh-clean 只读核实）、未发现规约内部硬矛盾、未发现硬规则违反（审查全程只读仓库，仅新建本报告与共用日志；实验在 /tmp 副本完成）。

## 结论

**verdict: ready**——IR4-01/IR4-03/IR4T-01 三项修复属实且被核实（其中 IR4T-01 经双变异证明钉住），IR4-02 维持 open info 且记录如实；证据重绑绑定当前摘要、内证完整；独立复跑 4/4 + 40/40 与证据一致。新增 IR4-04（info 非阻断）备查。independent_review 层由主代理按 evidence/README 规则挂接本报告对应的审查记录（task-004-review-2.json）后转 done；届时 TASK-001/003 的 4 条门禁 FAIL（缺当前代码证据，源于审查记录待换绑的诚实中间态）应一并清零。
