# TASK-001 实现独立审查 · 第七轮（CHG-006 规约批次后的重绑复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于主代理实现线；上一轮第七位审查员因 API 限流中断、未留任何文件，本轮从头执行） |
| 日期 | 2026-12-03 |
| HEAD | 0fa77df（0fa77dfa3e2cf6f28027a9e7242acba5a663a1ea；工作区含主代理已重绑、尚未提交的 evidence/ 与 reviews/ 文件，属本轮审查对象） |
| SPEC_SHA256 | f0a03e04a2a8076d9c808a7d0cb9baaa0355f3abd4ba1a351c31f0f5cdb9bc15 |
| TASK_DEFINITIONS_SHA256 | 762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd |
| TASK-001 CODE | 8f7c3ca37fb8f8d927bb80bd7eb8a0967418bca3f72b545954f5fa9914012062 |
| 审查范围 | services/api（实现 + 生成管线 + 运行时校验）、tests/integration、evidence/task-001-*（重绑后）、reviews/001-slice-readiness.json 与 evidence/README.md 的未提交改动；所审代码对照提交 a88ce63（第六轮）→ HEAD |

命令原始输出全文见 [evidence/task-001-review-7.log](../evidence/task-001-review-7.log)（下文 §编号即该日志的 `## [n]` 段）。

## 1. 实际执行的命令与关键输出

- **摘要核对**（§1–§3）：`python3 tools/check_specs.py --digest / --task-digest / --code-digest TASK-001` 输出与上表三项摘要逐字符一致。
- **范围变化核实**（§4–§8）：`git diff --stat a88ce63 HEAD -- services/api/src services/api/scripts tests/integration services/api/package.json` 仅 `services/api/src/http/contract.generated.json`（+22386/−45）；全量 name-only diff 其余均为主代理/规约侧文件。`git show --stat 74fada0 / 0fa77df` 仅 `tests/android/README.md` 与 `tests/android/run-device.mjs`——在 TASK-001 `allowed_paths`（services/api/、tests/integration/）之外；`--code-digest` 按 `code_digest(root, allowed_paths)` 词法取子集（tools/check_specs.py:103–113），故这两个提交不影响 CODE 摘要。`git status --porcelain services/api tests/integration` 为空：范围内工作区与 HEAD 一致，摘要即 HEAD 状态。
- **生成物复现**（§18）：`node scripts/gen-contract.mjs` 后 `git diff --exit-code -- src/http/contract.generated.json` exit 0，输出行 `contract.generated.json: 21 operations, source 66f43b22b652…` 与证据 log 一致。
- **全量测试**（§27）：`npm run build && npm test` exit 0；契约 4/4、集成 14/14（AC-001~014 逐条具名通过），与两份证据 log 的声明完全一致。
- **独立增量比对**（§24）：从 `git show a88ce63:specs/contracts/openapi.json` 提取旧契约，脚本比对——SLC-001 四个操作对象逐字节相同；其引用的 **16 个组件**（5 parameters：Cursor/FamilyId/IdempotencyKey/PageSize/PatientId；6 responses：BadRequest/IdempotencyConflict/NotFound/Unauthenticated/Unavailable/ValidationFailed；5 schemas：FamilyCreate/FamilyCreated/Patient/PatientCreate/PatientPage）全部逐字节相同；共享 Error 组件的真实增量恰为 code 枚举 +3（PAYLOAD_TOO_LARGE/VERSION_CONFLICT/STATE_CONFLICT，无删除）与新增可选属性 conflict（required 仍为 code/message/requestId，conflict 不入 required）。
- **响应集合稳定性**（§34）：新旧生成物中四个 SLC-001 操作的状态码集合完全一致（201/400/401/404/409/422/503 与 200/400/401/404/422/503）；旧 4 操作 → 新 21 操作；sourceSha256 6c46f349… → 66f43b22b652…。共同状态下嵌入 schema 的差异仅为 deref 后内联的 Error 加性增量。
- **门禁全量**（§29）：`python3 tools/check_specs.py`（无参数）FAIL 6 行，逐项溯源（§30–§31）：全部源于 `evidence/task-001-review-6.json`（及 TASK-002 同族文件）仍绑第六轮摘要 65e2ef64…/268fc33a…，而 contract/integration 两份证据已绑当前摘要——是重绑批次尚未收口的**预期中间态**，非实现缺陷（见 IR7I-01）。
- **状态与时间线**（§36–§37）：AC-001~014 在 acceptance.json 全部 `specified`（未冒充 verified）；mtime 序：测试 log/JSON 14:48:57 → 就绪 JSON 14:50:09，记录后于事实。

## 2. 逐项结论

1. **假 PASS/假证据检查（阻断类）**：通过。两份证据 JSON（id/layer/task/spec_digest/code_digest/cases/command/exit_code/output_path/timestamp/environment 十一字段齐全，exit_code=0，spec_digest/code_digest 等于当前值）；log 存在且与 JSON 声明一致（`contract.generated.json: 21 operations, source 66f43b22b652…`、契约 4/4、集成 14/14、AC-001~014 具名行齐全，§14–§16）。本审查员在本机独立重跑 `npm run build && npm test` 复得 4/4 + 14/14（§27），证据声称的运行真实发生过且可复现。
2. **生成管线硬约束**：成立。gen-contract.mjs 只解析文档内 `$ref`（非 `#/` 开头直接抛错、循环与悬空 $ref 均失败，含 parameters 的整体 deref，§读取源码 15–28/48 行）；输出确定性（固定键序 + `JSON.stringify(…, null, 2)`），实测逐字节可复现（§18）；`sourceSha256 = sha256(openapi.json 原始字节)`（54 行），契约测试第 1 项重生成后与入库文件比对、使手改必被检出（tests/integration/contract.test.mjs:23–27，本轮实跑通过）；**header() 修复核实**：生成脚本 41 行恒写 `required: v.required === true`，生成物中四个操作全部响应的 `Cache-Control`/`X-Request-Id` 均 required:true（401 另有 WWW-Authenticate:true，201 另有 Idempotency-Replayed:true，仅 409 的 Retry-After 为 false），与本批修复意图一致（§21）。
3. **运行时 makeAjv() 对新增 schema 的隔离**（services/api/src/contract.ts）：校验器按 `kind:operationId:location:field` 键**惰性编译并缓存**（74–81 行），SLC-001 路由仅引用 createFamily/createPatient/listPatients/getPatient 四个 operationId（routes.ts:72/92/110/145），17 个 SLC-002 操作在 src 中除生成物数据本身外零引用（§38）——新 schema 不会在生产路径被加载。Error 的加性增量（枚举 +3、可选 conflict）只会放宽接受域，不可能使既有 SLC-001 响应失效；生成物为全 deref 内联（无任何 `$ref` 残留），SLC-001 响应嵌入的组件即其引用的 16 个 + Error，未混入 SLC-002 组件。契约测试第 3 项对全部 21 个操作（含 17 个新操作）的示例做接受/拒绝校验，实跑通过——新 schema 无编译错误。
4. **证据 note 声明准确性**：准确。「SLC-001 四个操作与所引用的 16 个组件逐字节未变，共享 Error 仅 code 枚举 +3 值与新增可选 conflict 属性」由本审查员独立脚本比对逐项证实（§24）；「SLC-001 响应集合不变」由 §34 证实；时间戳、environment、command 均与 log 吻合。
5. **已知未做**：AC-001~014 状态仍为 `specified`（§36），与本轮报告口径一致，不冒充 verified；身份仍为测试夹具（DEC-005 未决）。
6. **主代理未提交的重绑文件**：reviews/001-slice-readiness.json（spec_digest/task_definitions_digest 更新为当前值、IR5-01/02/03 关闭、新增 CHG-006 rebind_ready history 条目）与 evidence/README.md（CHG-006 设备层口径、IR2-06 以 DEC-021 关闭、清单排除项更新说明）内容与本轮核实的事实一致，且新增 limitations 如实记录「最终摘要 f0a03e04… 的规约澄清由主代理完成、未经就绪审查员复核」——诚实、无冒充。

## 3. Findings

| ID | severity | blocking | status | 摘要 | evidence |
|---|---|---|---|---|---|
| IR7I-01 | info | 否 | open（由重绑收口提交关闭） | specs/tasks.json 的 TASK-001 仍绑第六轮：evidence 列表指向 task-001-review-6.json，note 仍载 SPEC 65e2ef64…/CODE 268fc33a…/「六轮审查」，task-001-review-6.json 摘要已过期 → 门禁全量跑 `FAIL: TASK-001 证据规约快照过期 / 缺当前代码证据`（×2）。这是重绑批次的预期中间态：本报告即第七轮审查层，收口需同批新建 evidence/task-001-review-7.json（绑当前摘要）、更新 tasks.json evidence 列表与 note，FAIL 即消。 | §29–§31；tools/check_specs.py:295–301 |
| IR7I-02 | info | 否 | open（由重绑收口提交关闭） | evidence/README.md 仍写「当前有效、被 TASK-001 引用的是 task-001-review-6」，第七轮出具并替换引用后该句过时（与上批 IR6I-02 同型）。 | §33 |
| IR7I-03 | info | 否 | open（接受为生成器既有语义，无需改动） | deref 整节点替换会丢弃 `$ref` 的同级键：openapi.json Error.conflict 的同级 description（「仅 VERSION_CONFLICT 时返回…」）在生成物中被 VersionConflictDetail 自身的 description（「版本冲突详情…」）取代。纯文档字段，无校验影响，契约示例与集成响应校验均通过；记录在案供后续契约作者知悉（勿依赖 `$ref` 同级键）。 | §23、§26 |

无阻断项。第二轮以来的 IR2-02（缓存键无回归断言）、IR4-04/IR5-04（范围外不作废，有意边界）维持 open 非阻断，本轮不新增同族项。

## 4. Limitations

- 本审查员未做 SLC-002 的实现审查（尚无实现，仅契约）与 16 组件之外的新增组件逐字节复核（依赖生成器 deref 语义 + 契约测试全覆盖示例校验）；就绪审查员的全量比对不复述，仅按 brief 独立核实了 SLC-001 相关子集。
- 集成测试为本机 embedded-postgres 真实运行，但不代表真实登录（DEC-005 未决）、真机或用户验收；AC 状态仍为 specified。
- `npm test` 会重算生成物并重建 dist/（被 .gitignore 忽略、不在代码清单），CODE 摘要不受影响（§28 构建后范围内仍干净）；但 evidence/README.md 自述的「干净检出复算」惯例意味着收口提交前不应再于清单范围内改文件。
- 门禁全量 FAIL（IR7I-01）在本审查时点真实存在；本报告不据此判 blocked，因为失败源是等待本报告的收口文件而非实现/契约/测试，且 contract/integration 两层证据已绑当前摘要并由本审查员复现。若收口提交未按 IR7I-01/02 完成，则下一轮应以门禁输出为准重新评估。

## 5. 结论

TASK-001 实现范围内自第六轮所审提交 a88ce63 以来唯一变化是重新生成的 contract.generated.json（SLC-002 契约并入，SLC-001 四操作与 16 个引用组件逐字节未变，共享 Error 仅加性放宽）；生成物逐字节可复现、header 修复在位、运行时对新 schema 惰性隔离、build + 契约 4/4 + 集成 14/14 全部由本审查员独立复现，证据链真实准确。剩余工作仅为 IR7I-01/02 的收口提交（主代理）。

VERDICT: TASK-001=ready CODE=8f7c3ca37fb8f8d927bb80bd7eb8a0967418bca3f72b545954f5fa9914012062
