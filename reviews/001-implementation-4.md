# TASK-001 第四轮窄范围独立审查报告（review round 4，CHG-004 重绑）

- 审查者：claude-sonnet-5-5 via T3 Code，独立于实现代理（跨供应商流程）
- 日期：2026-12-01T16:53+08:00（完成）
- 范围：仅 CHG-004 带来的 TASK-001 范围内变化（openapi 必备响应头声明、contract.generated.json 重生成、contract.test.mjs 新断言、verify-toolchain.mjs IR3-01 修复、三层实现证据重生成），并抽测前几轮修复是否完好
- 输入：`AGENTS.md`、`changes/004-scoped-code-digest.md`、`reviews/001-implementation-3.md`、`evidence/task-001-review-3.json`、当前工作区（基线提交 4336b47 + 未提交的 CHG-004 改动）
- 输出：本报告（按本轮授权，**未**新建 evidence/task-001-review-4.json/.log，见 §7 限制）
- 结论：**verdict = blocked**。唯一阻断项 IR4I-01：CHG-004 变更记录与 `evidence/task-001-integration.json` note 声称"harness.mjs 必备响应头已改由生成物 `header.required` 驱动、删除手工 mandatory 清单"，但 `tests/integration/harness.mjs` 相对 4336b47 **零改动**（mtime 13:33，早于本轮全部工作），手工清单仍在、`header.required` 无任何消费方——两处记录与代码事实不符，且其声称的集成层强化（成功响应上的 X-Request-Id 必备校验）不存在（已实验证实）。其余各项（生成物可重复、契约覆盖、红例验证、全绿、IR3-01 修复、历史修复回归）全部通过。修复路径已给出且代价小（§IR4I-01）。

## 1. 范围与方法

全部实验在 `/tmp/fh-r4` 副本进行（`cp -r` 全仓库 + `node_modules` 符号链接回真仓库，brief 明示允许）；真仓库内只做只读命令（git diff/status、digest 复算、门禁、读文件）与唯一允许的写入 `reviews/001-implementation-4.md`。Node v24.22.3（/opt/node-v24.22.3-linux-x64）。

1. 通读 CHG-004、review-3 报告与 `task-001-review-3.json`，对照 `git status`/`git diff` 逐文件核对声称的变化清单；
2. 生成物可重复性：副本内 `npm run gen:contract` × 3 轮（含红例实验前后），`cmp` 逐字节比对真仓库工件；
3. 契约覆盖矩阵程序化提取：4 操作 × 26 个（操作，状态码）响应的每个响应头 `required` 标记逐一比对 openapi（4 个内联成功响应 + 6 个 components/responses）；
4. 红例实验三组（见 §4）：改 app.ts / 改 openapi.required / 剥离 WWW-Authenticate，全部先验证源码与 dist 改动生效再跑测试，跑完即恢复并重建；
5. 全绿复核 × 2 轮完整 `npm test`；evidence JSON↔log 的 command/exit_code/时间线/摘要程序化核对；
6. verify-toolchain.mjs 四种参数情形行为测试（全部在副本内，未触碰真仓库 evidence/ 路径）；
7. 门禁与检查器自测当前状态取证，并在副本内**模拟**两项待完成的收尾重绑（review-4 证据 + slice-readiness 重绑）验证修复后可达 PASS/28 项全过；
8. 回归抽测：src/*.ts、slc001.test.mjs、harness.mjs 的 mtime + git status、contract.ts 缓存键、依赖归属（两份 package.json + node_modules grep）、openapi X-Request-Id 计数。

过程说明：副本内有一次红例实验因命令被移入后台导致执行序错乱（errors.ts 剥离未生效于最终那次运行），该次结果作废不计入结论；已按"改后先 grep 源码与 dist 再跑"的步骤重做并得到有效结果（§4c）。

## 2. 逐项结论

### (1) 生成物可重复 — 通过

- 副本内 `cd services/api && npm run gen:contract` 后 `cmp` 真仓库 `contract.generated.json`：**逐字节一致**（红例实验前后共 3 轮均一致）。`sourceSha256=6c46f3490f77…` 与 evidence log 内记录一致。
- 覆盖矩阵（程序化提取生成物，26 个响应）：`createFamily`/`createPatient` 201,400,401,404,409,422,503、`listPatients`/`getPatient` 200,400,401,404,422,503 —— **全部 26 个响应** `X-Request-Id required:true` 且 `Cache-Control required:true`；401 另有 `WWW-Authenticate required:true`；201 另有 `Idempotency-Replayed required:true`；409 的 `Retry-After required:false`（条件必备语义在描述里，符合设计）。与 openapi 的 10 个响应声明（4 内联 + 6 components）逐项对应，deref 展开一致。

### (2) 测试未弱化 — 部分通过（问题见 IR4I-01）

- **harness.mjs 相对 HEAD（=4336b47）零改动**（`git diff` 为空，mtime 2026-12-01 13:33）。原手工清单原样存在（`harness.mjs:112-119`：401→WWW-Authenticate、201→Idempotency-Replayed、409+IDEMPOTENCY_IN_PROGRESS→Retry-After）；`Cache-Control: no-store` 无条件断言（:110）；≥400 时 `requestId === X-Request-Id`（:130）。**没有任何断言被删除或削弱**。
- **但 CHG-004 与证据 note 声称的"必备响应头改由生成物 `header.required` 驱动（删除手工清单）"不存在**：全文件无 `required`/`header.required` 消费，生成物里的 `required` 字段在集成层没有任何读取方。所谓"新增 X-Request-Id/Cache-Control 必备断言"只落在 contract.test.mjs（声明层），集成层（行为层）没有对应强化——成功响应缺 X-Request-Id 集成测试不红（§4a 实验证实）。
- contract.test.mjs 新增断言确认在位（:50 `gen.responses[status].headers['X-Request-Id']?.required === true`）且存活（§4b）。
- app.ts 核实：`app.ts:46` 在 `onRequest` 钩子设置 `Cache-Control: no-store` 与 `X-Request-Id: req.id`（`genReqId: () => randomUUID()`，36 字符，满足 schema string 1..200），先于鉴权 401 抛出、body 解析 400、notFound 404、errorHandler 422/409/503 —— **所有响应都会携带**，与契约声明一致。

### (3) 会变红验证 — (a)(b) 通过；(c) 按 brief 无法执行（其前提即 IR4I-01），已做等效验证

| 实验 | 操作 | 结果 |
|---|---|---|
| (a) | 副本内注释掉 `app.ts:46` 的 `.header('X-Request-Id', req.id)` → `npm test`（先 build） | 集成 **9/14 失败**、exit 1，失败信息全部为 `requestId 应与 X-Request-Id 一致 … → 401/422/…`；契约 4/4 仍过（契约层不测运行时，符合分层）。**注意**：纯 2xx 的 5 个用例（AC-001/003/007/013/014）仍通过 —— 集成层对成功响应无 X-Request-Id 必备校验，只靠 ≥400 的 requestId 一致性兜底 |
| (b) | 副本内把 components `Unauthenticated` 的 `X-Request-Id.required` 改 false 并先 `gen:contract` 再跑 `test:contract` | **2/4 失败**、exit 1：`AssertionError: createFamily 401 必须声明必备响应头 X-Request-Id` —— 新断言存活。若只改 openapi 不重生成，则新鲜度用例（逐字节比对）先红，套件同样变红 |
| (c) | brief 要求"把 harness 里 `spec.required ||` 去掉" | **无法执行：harness.mjs 中不存在任何 `spec.required` 引用** —— 该前提即 IR4I-01 本身。等效验证：剥离 401 的 `WWW-Authenticate`（源码+dist 双重 grep 确认生效）→ 集成 **2/14 失败**（AC-002、AC-010），信息 `缺响应头 WWW-Authenticate (POST /families → 401)` —— 手工清单是承重的、活的；结合 (a) 可见集成层的"必备头"体系仍是硬编码清单而非契约驱动 |

### (4) 全绿复核 — 通过（真仓库门禁当前为红，见 IR4I-02）

- 副本内完整 `npm test` 两轮（红例前、恢复后各一轮）：契约 **4/4** + 集成 **14/14** = 18/18，exit 0，两轮一致。
- evidence 一致性（程序化核对，非肉眼）：
  - `task-001-contract.json` / `task-001-integration.json` 的 `spec_digest=1725eccf…4346`、`code_digest=5357eac6…d0ec` 与 `python3 tools/check_specs.py --digest` / `--code-digest TASK-001` 复算值**逐字相同**；
  - 两份 JSON 的 `command` 与 log 首行逐字一致；`exit_code=0` 与 log 尾行一致；
  - 时间线自洽：contract ts 16:13:05(+08) ≈ log 尾；integration ts 16:13:16 与 duration_ms 10697、PG 启动 16:13:08 / 关闭 16:13:16.657 吻合；**AC-011 3460ms 且 PG 日志含真实 `canceling statement due to lock timeout`**（等锁用例约 3s，与 brief 预期一致）；AC-012 含 `INJECTED-SECRET memberships failure` 触发器日志；
  - 日志中 PG 二进制路径属 `tests/integration/node_modules/@embedded-postgres/...`（IR2-01 结论未回归）。
- 真仓库门禁 `python3 tools/check_specs.py`：当前 **FAIL ×3**（SLC-001 ready 审查过期 / TASK-001 证据规约快照过期 / 缺当前代码证据）—— 三条全部源于 CHG-004 自身列明的待收尾步骤（slice-readiness 仍绑旧 SPEC 82fffdbb；TASK-001 evidence 列表仍含 review-3，其绑定旧 SPEC/全量 CODE）。副本内模拟"review-4 证据 + slice-readiness 重绑"后：**门禁 PASS、检查器自测 28/28 OK**。检查器自测在当前真状态同样 2 例失败（test_baseline、test_task_status_…，夹具复制真实 evidence 所致），模拟重绑后全过 —— 判定为待收尾状态而非 check_specs.py 逻辑缺陷。

### (5) verify-toolchain.mjs（IR3-01 修复）— 通过，IR3-01 = resolved

| 情形 | 结果 |
|---|---|
| 无参数 | exit 2，stderr 用法提示 |
| 已存在路径（touch /tmp/vt-existing.json） | exit 2，`拒绝覆盖已存在的证据文件` |
| `-x` 开头参数 | exit 2 |
| 守卫时序 | 三种失败情形均**未产生 `.data`**；代码顺序上守卫在 `new EmbeddedPostgres(...)`（:41）之前（:8-10），无任何 PG 操作先行 |
| 新路径 /tmp/vt-new-r4.json | exit 0；stdout 为纯 JSON 且与输出文件深度相等；6 步全 ok（start/connect_over_tcp/transaction_rollback/write_read/stop/tsc_available）；PG 日志 15 行全在 stderr、stdout 0 行；`services/api/.data` 运行后不存在；版本与 review-3 记录逐包一致（fastify 5.12.8、pg 8.23.1、ajv 8.20.0、ajv-formats 3.0.1、typescript 5.9.3、embedded-postgres 19.0.0-beta.20） |

未对真仓库 evidence/ 下任何路径运行（brief 禁止项已遵守）。

### (6) 回归面 — 前几轮修复全部完好；本轮改动未引入新代码问题

| 项 | 核实方式 | 结论 |
|---|---|---|
| IR1-01/02/05（AC-009/AC-011 用例、409 处理中分支、依赖归属） | slc001.test.mjs mtime 13:51:50（早于 review-2 完成 14:01）且不在本轮改动清单；`lock_timeout`/`IDEMPOTENCY_IN_PROGRESS` 相关断言在位 | 未回归 |
| IR1-03 / IR2-02 | `contract.ts:98` 缓存键 `param:${id}:${location}:${field}` 在位；contract.ts mtime 13:51:50 未改 | 未回归（IR2-02 维持 open，符合预期） |
| IR1-06 / IR2-01（embedded-postgres 归属与脚本重写） | 两份 package.json 逐项核对（api: ajv/ajv-formats/fastify/pg + dev typescript；tests/integration: 含 embedded-postgres）；services/api/node_modules 无 embedded*；本轮独立复跑 6 步全 ok | 未回归 |
| IR1-04（X-Request-Id 契约声明） | openapi.json 中 X-Request-Id 计数 = 10（全部响应声明） | **经 CHG-004 resolved** |
| IR3-01（缺省输出路径覆盖历史证据） | §5 四情形行为测试 | **本轮 resolved** |
| 本轮新增改动（openapi/生成物/contract.test/verify-toolchain/check_specs.py+自测） | 全部走查 + 行为测试 | 未发现新代码缺陷；问题仅在记录与声称层面（IR4I-01）与收尾状态（IR4I-02） |
| 文档措辞（AGENTS.md 规则 7、evidence/README、snapshot-inputs.note） | diff 走查 | 与 CHG-004 描述一致，无事实错误 |

## 3. Findings

| ID | severity | blocking | status | 一句话 |
|---|---|---|---|---|
| IR4I-01 | medium | **是** | open | harness.mjs "契约驱动必备头"的变更记录与证据 note 与代码事实不符；集成层对成功响应无 X-Request-Id 必备校验 |
| IR4I-02 | medium | 否（收尾必办） | open | 真仓库门禁 3 红 + 检查器自测 2 失败 + tasks.json 旧绑定 —— 全部为 CHG-004 列明的待收尾步骤，模拟验证可一步修复 |
| IR4I-03 | low | 否 | open | contract.test 未断言 Cache-Control 的 required 标记；覆盖断言取 import 时工件（靠新鲜度用例兜底）；X-Request-Id 的 1..200 长度无运行时校验方 |

### IR4I-01（medium / blocking / open）：CHG-004 与集成证据 note 声称的 harness.mjs 契约驱动改造不存在

- **事实**：`changes/004-scoped-code-digest.md`："tests/integration/harness.mjs：必备响应头改由生成物的 header.required 驱动，删除手工维护的 mandatory 清单"；`evidence/task-001-integration.json` note："必备响应头由契约 header.required 驱动：Cache-Control、X-Request-Id、WWW-Authenticate、Idempotency-Replayed…"。实际：`git diff 4336b47 -- tests/integration/harness.mjs` 为空，mtime 13:33（早于本轮 16:0x 的全部 CHG-004 工作），`harness.mjs:112-119` 手工 mandatory 清单原样在位，`required` 字样在文件中的唯一出现是注释"openapi 的 header 对象未标 required"（该注释随新契约也已过时——现在标了）。
- **后果（已实验证实，§4a）**：从服务器移除 X-Request-Id 后，仅含 4xx 的 9 个用例红（requestId 一致性兜底），纯 2xx 的 5 个用例（AC-001/003/007/013/014）全绿——即"服务端只在错误响应发 X-Request-Id"可通过全部 18 项测试。CHG-004 声称的设计（required 由契约驱动）本可堵住此口。本轮 brief 的验收项 2 与红例 (c) 均以此为前提，无法通过。
- **性质**：代码与测试本身不弱于 4336b47（无削弱），三层实现证据的 digest 绑定真实；问题在**记录真实性**（变更记录与证据 note 描述了不存在的改动）与**声称的强化缺失**。本仓库以规约与证据的真实性为根基（AGENTS.md 5/6/7，evidence/README"日志语义…仍需核验"），续接者按规则"先读编号最大的一份 changes"会首先读到这句不实描述。
- **建议修复（二选一，均需在 TASK-001 收口前完成）**：
  1. **补实现（推荐）**：按 CHG-004 原意改 harness（`if (spec.required) assert value !== undefined`，删除手工清单中已被 required:true 覆盖的 WWW-Authenticate/Idempotency-Replayed 项，保留 Retry-After 条件必备分支），随后因 code_digest 变化按流程重跑 `npm test`、重生成两份实现证据并重绑（含本报告之后的 review-5 或在本轮报告勘误中说明）；或
  2. **改记录**：修正 `changes/004-scoped-code-digest.md` 与 `evidence/task-001-integration.json` note 为实际状态（"手工清单保留，required 声明仅由 contract.test 在声明层断言；成功响应的 X-Request-Id 必备性暂无行为层校验"），并把该缺口登记为 open 项延后处理。注意 evidence JSON 属证据文件，修改应伴随一次真实重跑（或由实现者按 evidence/README 规则勘误并留痕）。

### IR4I-02（medium / 非阻断 / open，收尾必办）：当前工作区门禁 3 红、检查器自测 2 失败、tasks.json 绑定过期

- **事实**：`python3 tools/check_specs.py` → `SLC-001 ready审查缺失或过期`、`TASK-001 证据规约快照过期`、`TASK-001 缺当前代码证据`；`tools/tests/test_check_specs.py` → 28 项中 2 失败（其夹具复制真实 evidence，继承同一根因）；`specs/tasks.json` TASK-001 note/evidence 仍指旧 SPEC `82fffdbb…`、旧全量 CODE `1eba3783…` 与 review-3；`reviews/001-slice-readiness.json` 仍绑旧 SPEC。
- **定性**：三条门禁红全部对应 CHG-004 "需要重验或失效的证据"一节自行列明的待收尾步骤（本 review-4 即其中一环），非实现缺陷；副本内模拟（review-4 证据 JSON + slice-readiness 重绑到新 SPEC）后门禁 PASS、自测 28/28。
- **建议**：本报告被接受后按序完成：新建 `evidence/task-001-review-4.json/.log`（绑定 SPEC `1725eccf…` + CODE `5357eac6…`，cases AC-001~014，引用本报告）→ 更新 tasks.json evidence 列表与 note → slice-readiness 重绑（其自身按流程需独立审查）→ 重跑门禁与自测至全绿。**在此收尾完成前，仓库不处于可交接状态。**

### IR4I-03（low / 非阻断 / open）：契约层断言的两个小缺口

- contract.test.mjs:49 断言 Cache-Control **存在**但未断言其 `required === true`（本轮仅给 X-Request-Id 加了 required 断言）；建议补齐使两个必备头对称。
- 覆盖断言（:50）校验的是 **import 时刻**的生成物副本：若改 openapi.required 后忘记重生成，仅新鲜度用例（:23-30）先红、覆盖用例单看仍绿。套件整体仍会红（本轮 (b) 两种次序均验证），属纵深防御说明，不构成缺陷；如在意可将覆盖断言改为读重新生成的盘上文件。
- X-Request-Id 声明为 string 1..200，但集成 harness 对 string 型 schema 无长度校验（仅 boolean/integer/minimum/const），`validateResponse` 只校验 body —— 该头的长度边界当前无运行时校验方。服务端 `genReqId=randomUUID()`（36 字符）实际无风险，仅登记。

## 4. Verdict

TASK-001 的实现代码、契约声明、生成物、两层实现证据与摘要绑定本身经本轮全部验证为真且全绿；IR3-01、IR1-04 经本轮确认 resolved。但 CHG-004 收口状态包含一条与代码事实不符的关键记录（IR4I-01，两处：变更记录 + 集成证据 note），且其声称的集成层强化不存在 —— 在该记录按 IR4I-01 的两个选项之一纠正、并完成 IR4I-02 的既定收尾序列之前，不能接受 CHG-004 对 TASK-001 的重绑收口。

**verdict = blocked**（唯一阻断项 IR4I-01；修复代价小、路径明确，修复后无需重跑本轮其余各项验证——除选项 1 因 code_digest 变化需按流程重跑测试与重生成实现证据外）。

## 5. 审查者限制（如实声明）

- 按本轮授权只新建了本报告，**未**产出 `evidence/task-001-review-4.json/.log`——该证据应由实现者据本报告与 §2 命令清单生成，本报告中的命令与输出摘录未经证据层封装；
- 门禁 3 红的"模拟修复"在 /tmp 副本以程序写入模拟文件完成，未在真仓库演练；
- `npm ci` 全新安装路径、真实登录（DEC-005 未决）与真机验收不在本轮范围，与历轮一致；
- 副本 node_modules 以符号链接共享真仓库依赖，依赖一致性由 package-lock + `npm ls`（review-3）+ 两轮测试运行佐证；
- 副本内一次红例实验因后台化导致执行序错乱已作废重做（§1 过程说明）；作废运行未影响真仓库。

SPEC 复核：`1725eccf0e90d65c0f0397e6aaa9653f20156e829fdca60e7a0d216727ea4346`；TASK-001 范围代码摘要：`5357eac64fd6ade5831a047bed3baceaa2dd205a9be1af75ea911d857515d0ec`。
