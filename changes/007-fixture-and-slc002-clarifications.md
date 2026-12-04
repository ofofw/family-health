# CHG 007 检查器自测夹具修正、SLC-002 两处读法澄清与过期状态措辞

变更ID与原因：CHG-007。TASK-003 收口（TASK-003 转 done，提交 `2ee9c22`）后规约检查器自测出现一项恒红，连同第一轮独立审查（`reviews/003-implementation.md`）登记给「下一批规约改动」的事项，攒成一批、只重绑一次：(1) `tools/tests/test_check_specs.py` 的 `test_task_status_evidence_note_change_keeps_digest_and_review` 夹具只把 `in_progress` 的后续任务退回 `planned`，一旦有 `done` 任务依赖 `tasks[0]`（现为 TASK-003 → TASK-001），断言「只取决于本测试的改动」在任何真实状态下都不成立；(2) 两处读法出入——completeUpload 实际不产生 `verifying` 会话状态（IR3-02，low）、restoreDocument 同键重放只要求「记录未被清除」而不要求资料在档（IR3-04，info），契约原文均有歧义；(3) 契约与切片文件里三处随进度过期的状态措辞（「SLC-002 为规约阶段，待独立就绪审查后实现」等，SLC-002 自 CHG-006 起 ready 且操作 1–10 已实现）。同批顺带落 IR3-01/IR8I-01（路由层错误缺契约必备头，medium）与 IR3T-01/IR3T-03 的代码与测试修复：它们在 TASK-001/TASK-003 范围内，本来就要求重绑这两份证据，与本批合并只多审一次。

用户指令或工程依据：审查建议（IR3-02/IR3-04「下批规约改动时处理」；IR3-01「随下一批代码改动修复」）；AGENTS.md 规则 6（规约改变须记录、旧证据失效）、规则 7；用户 2026-12-03 指示「落规约攒成一批，只重绑一次」。两处澄清均为审查员列出的两种处理方式之一，由主代理（AI）选定并说明，不改共同可见、费用与首版范围。

原行为与新行为：
- **检查器自测**（`tools/tests/test_check_specs.py`）：夹具改为把 `tasks[0]` 之外的全部任务不论当前状态一律退回 `planned`（它们都可能直接或间接依赖 `tasks[0]`），断言才真正只取决于该测试自己的改动。检查器本体（`tools/check_specs.py`）未改。
- **上传会话状态机**（`specs/domain.md`、`specs/slices/002-intake-recognition-review.md`、`specs/contracts/openapi.json` 的 `UploadSession.status` 描述）：状态序列仍是 pending → uploading → verifying → saved，新增括注「verifying 为保留态：校验在 completeUpload 同一请求内完成，轮询不保证观察到，客户端不得依赖」。枚举值与序列不变，只说明首版不保证可观察到该状态。
- **restoreDocument 重放**（`openapi.json` 操作描述；切片「删除与回收站」补一句）：「仍先验证资格与资料存在」补为「资料存在指记录未被清除，与其当前在档/回收站状态无关，重放不因之后的删除或再次恢复而改判」，与 `x-idempotency.deletion`（清除后同键请求 404）和切片通用规则「幂等重放返回原响应、不受版本前进影响」一致。
- **过期状态措辞去状态化**：`openapi.json` 的 `info.description` 与根 `x-status`、`specs/contracts/README.md`、`specs/slices/002-intake-recognition-review.md` 首段，把「SLC-002 待独立就绪审查后实现」等进度描述改为指向 `specs/slices.json`、`specs/tasks.json` 与 `evidence/`（切片首段状态由 specified 改为 ready，与 `specs/slices.json` 一致）。契约 `info.version` 0.2.0 → 0.2.1（仅描述与版本号变化，路径、操作、schema 形状逐字节未变；生成物 `contract.generated.json` 仅描述变化，`sourceSha256` 更新）。
- **代码（实现提交，TASK-001/TASK-003 范围）**：`services/api/src/http/app.ts` 把鉴权与必备响应头抽成 `authenticate()`，并以 Fastify `frameworkErrors` 选项处理路由层错误（畸形 URL `FST_ERR_BAD_URL`、路径参数超长 `FST_ERR_PARAM_TOO_LONG`）——未认证 401、其余 400 BAD_REQUEST，带 `Cache-Control`/`X-Request-Id`，不再回显路径；`tests/integration/slc001.test.mjs` AC-010 新增三条断言钉住；`slc002.test.mjs` AC-108 新增「资料删除后、清除后同字节重放均 404、不带 Upload-Replayed、不新写存储对象、不留临时字节」，并修正一处与代码不符的注释（IR3T-03）。`services/api/README.md` 处理顺序补一句。

影响的RQ、INV、SLC、operationId、AC、TASK：不改变任何 RQ/INV/SLC/operationId/AC 的期望与状态（AC-001~014、AC-101~121 仍为 specified）；不改变任务定义（TASKDEF 摘要 `762973e9…` 不变）；`specs/tasks.json` 任务定义字段未改。

是否改变共享/删除/费用/首版范围及已有授权依据：否。

数据迁移、兼容、异步任务与回退影响：无数据、无迁移。规约摘要变化一次（`f0a03e04…` → 见下）；TASK-001 与 TASK-003 范围代码摘要变化一次（`825b7906…` → 见下：生成物描述变化 + IR3-01 修复 + 测试）；TASK-002 范围代码摘要 `2cab66ef…` 不变。回退 = 还原本批的规约提交与实现提交并重新重绑。

需要重验或失效的证据：
- `reviews/001-slice-readiness.json`、`reviews/002-slice-readiness.json`：重绑到本次 SPEC 与（未变的）TASKDEF 摘要，经独立审查。
- `evidence/task-001-{contract,integration}.json`、`evidence/task-003-{contract,integration}.json`：同名重生成（干净检出，同一次运行）。
- `evidence/task-001-review-8.json` → 由第九轮复核出具 review-9 并替换引用（review-8 原样保留仅追溯）；`evidence/task-003-review.json` → 由第二轮增量审查出具 review-2 并替换引用。
- `evidence/task-002-integration.json`：服务器工作克隆干净检出重跑（代码未变，仅规约快照变化）；`task-002-review-6.json` → 第七轮（兼确认 IR5A-02 关闭）。
- `evidence/baseline-check.*`：重跑（EV-SPEC-007）；上一版归档为 baseline-check-006。

独立审查结论、遗留问题：四项独立审查（均为 claude-sonnet-5-5 via T3 delegate，串行派发，审查员不 commit/checkout/stash、不改受跟踪文件、实验只在 /tmp 或服务器一次性副本），全部 0 阻断：

1. **就绪重绑复核**（`reviews/007-readiness-rebind.md`，verdict `rebind_ready`，所审 `69f4722`）：剥离 5 处已知描述变化后 openapi 新旧深度相等，SLC-001 四操作与引用组件逐字节未变（仅 `UploadSession.status.description` 一处差异）；两处澄清对照 `x-idempotency.deletion`、切片通用规则与 AC-114/117/118 无内部硬矛盾；生成物重新生成逐字节一致、`sourceSha256` = sha256(openapi.json)；检查器本体未改，夹具修正经两组变红演练（旧夹具 → 红；混入 title 改动 → 红于 TASKDEF 断言）证明承重；重绑证据与日志一致并由审查员独立复跑（契约 4/4、集成 25/25）；副本模拟换新三份旧审查记录后门禁 PASS、检查器自测 36/36。非阻断 IR7R-01（TASK-003 备注占位符未展开，主代理已修）、IR7R-02（TASK-002 证据 timestamp 取服务器运行时刻，接受）、IR7R-03（EV-SPEC-007 待重跑，已重跑）、IR7R-04（备注开头残留 in_progress，已修）。两份就绪记录各追加一条 `rebind_ready` history，SLC-001/SLC-002 维持 ready。
2. **TASK-003 第二轮**（`reviews/003-implementation-2.md`，verdict `ready`，所审 `74df781`）：IR3-01/IR3T-01/IR3T-03 修复属实且被测试钉住——变异三组均变红（删 `frameworkErrors` 行 → AC-010 红；仅删 `documents.ts:72` 在档条件 → AC-108 红；401 分支改 400 → AC-010 红），控制组复绿；IR3-02/IR3-04 的规约澄清与 `documents.ts:463-468` 实现一致、无新矛盾；生成物可复现、增量无越界；独立重跑 4/4 + 25/25 与重绑证据逐用例一致。新增 info：IR3-05（框架错误日志含攻击者可控路径文本，仅入服务端日志，接受备查）、IR3-06（重绑证据 environment 重复句，已清理）、IR3T-04（AC-010 直连注入块未断言 requestId 与 X-Request-Id 相等及头长度，留待下次触碰 tests/integration）；IR3-03/IR3T-02 维持 info 备查。
3. **TASK-001 第九轮**（`reviews/001-implementation-9.md`，verdict `ready`，所审 `74df781`）：SLC-001 四操作行为未变（`authenticate()` 恒等重构、`frameworkErrors` 只影响路由层错误的非法请求、routes.ts/cursor.ts/errors.ts 零改动），slc001 14/14，AC-010 新增断言被两组变异证明有效；IR8I-01 resolved；新增 IR9I-01（info，与 IR3-05/IR3-06/IR3T-04 同源）。
4. **TASK-002 第七轮**（`reviews/002-implementation-7.md`，verdict `ready`，所审 `284f1dc`）：范围零改动（`git diff 0fa77df HEAD -- apps/android tests/android` 为空，CODE `2cab66ef…` 本机与服务器干净树复算一致）；重绑证据逐字段与日志一致，审查员在服务器一次性克隆 fh-rev7 @ `41dcd39` 独立复跑运行器：RUNNER_EXIT=0、230 行、36+14+4、RESULT PASS，与绑定日志结构化比对一致（PASSED 54/54）；用户指令①（彻底取消 VM-0-3 模拟器派工安排）文档处理属实，**IR5A-02 确认关闭**；CHG-007 规约变化未触及 TASK-002 的 cases、切片 001、DEC-011/021。新增非阻断：IR7A-01（low，门禁中间态，换绑即消除）、IR7A-02（info，evidence/README 三段滞后，已同步）、IR7A-03（info，runbook §2/§4.3 旧摘要，已刷新）。

遗留（均非阻断）：TASK-002 仍 in_progress——AC-403 device 层证据等用户指定具备 Android 模拟器的环境后按 `docs/device-emulator-runbook.md` 执行并复审（IR2-18 随之确认）；AC-401 真机留 SLC-005。审查日志 `task-003-review-2.log` 含 4 处按字节截断的多字节残片，收口时替换为 U+FFFD（内容不变，记录已注明）。TASK-003/TASK-001 info 备查：IR3-03、IR3T-02、IR3-05、IR3T-04、IR9I-01；TASK-002 info 备查：IR2-05/07/11/18/19/20。

当前文件快照及执行证据：

- 摘要：SPEC_SHA256 `6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7`（旧 `f0a03e04…`）；TASK_DEFINITIONS_SHA256 `762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd`（未变）；TASK-001 = TASK-003 范围 CODE `fc390c6aca7075bca4cae31ef6fbb0011013d69d64fe88e14342f00fe0914286`（旧 `825b7906…`：生成物描述变化 + IR3-01 修复 + 测试）；TASK-002 范围 CODE `2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`（未变）；openapi.json sha256 `4053883bcf0c2d0d23384fb4276f9aea2ab745657d06c42cc250ad29b9695fa5`（= 生成物 sourceSha256）。
- 提交链：`bf63966`（规约批次）→ `41dcd39`（实现）→ `69f4722`（证据重绑中间态）→ `74df781`（就绪重绑审查收口）→ `284f1dc`（TASK-003 第二轮 / TASK-001 第九轮收口）→ 本提交（TASK-002 第七轮收口 + EV-SPEC-007）。
- `evidence/task-001-{contract,integration}.{json,log}` 与 `task-003-*`：干净检出 /tmp/fh-clean @ `41dcd39`（npm ci；`npm run build && npm run test:contract` 4/4；`npm run test:integration` 25/25，slc001 14 + slc002 11），两任务共用同一次运行，2026-12-04T16:57:39+08:00，exit 0。
- `evidence/task-002-integration.{json,log}`：服务器工作克隆 /home/fhdev/fh-android-work 干净检出 @ `41dcd39`，ANDROID_HOME/JAVA_HOME 显式给定，`node tests/android/run-integration.mjs`，单元 36 + 集成 14 + 应用层 4，失败 0 跳过 0，写入增量 {patients:7,families:1,memberships:1} 一致，RESULT PASS，2026-12-04T08:40:31.360Z，exit 0（首次因漏传 ANDROID_HOME 失败的运行属环境问题，日志弃、不入库）。
- `reviews/001-slice-readiness.json`、`002-slice-readiness.json`：spec_digest 重绑；history 各追加两条（CHG-007 rebind → rebind_ready 独立复核）；001 的 findings 追加 IR7R-01~04（均已处理）。审查报告 `reviews/007-readiness-rebind.md`、日志 `evidence/slc-readiness-review-chg007.log`。
- `evidence/task-003-review-2.json`（EV-TASK-003-REVIEW-2，ready，10 条 findings）、`task-001-review-9.json`（EV-TASK-001-REVIEW-9，ready，2 条），共用日志 `evidence/task-003-review-2.log`，2026-12-04T17:44:51+08:00。
- `evidence/task-002-review-7.json`（EV-TASK-002-REVIEW-7，ready，29 条 findings），日志 `evidence/task-002-review-7.log`，2026-12-04T17:57:47+08:00。
- `evidence/baseline-check.{json,log}`：EV-SPEC-007，`python3 tools/check_specs.py && python3 -m unittest discover -s tools/tests -v`，门禁 FAIL=0、自测 36/36，运行时间见 JSON timestamp；上一版归档 `baseline-check-006.*`。
- `specs/tasks.json`：三任务 evidence 引用换为 review-9 / review-2 / review-7，备注追加；TASK-001 done、TASK-003 done、TASK-002 in_progress（定义字段未改）。`evidence/README.md` 三段与 `docs/device-emulator-runbook.md` §2/§4.3 同步（纯文档，不在任何摘要内）。
