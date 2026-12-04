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

独立审查结论、遗留问题：【审查完成后补：就绪重绑审查、TASK-001 第九轮、TASK-003 第二轮、TASK-002 第七轮的 verdict、变异验证与遗留项】

当前文件快照及执行证据：【重绑完成后补：三项摘要、各证据生成时间与命令】
