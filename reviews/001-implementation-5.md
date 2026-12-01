# TASK-001 第五轮窄范围复核报告（review round 5，仅 IR4I-01 修复及其证据重生成）

- 审查者：claude-sonnet-5-5 via T3 Code，独立审查员（跨供应商，与主代理无关），只读审查
- 日期：2026-12-01T17:20+08:00（完成）
- 范围：仅第四轮阻断项 IR4I-01（= 就绪审查 IR4-01）的修复与由此重生成的证据；不重复前几轮已通过项
- 输入：`reviews/001-implementation-4.md`（IR4I-01）、`reviews/001-slice-readiness-4.md`（IR4-01~05）、`changes/004-scoped-code-digest.md`、当前工作区（基线 4336b47 + 未提交 CHG-004 改动）
- 输出：本报告（唯一写入；未新建任何 evidence 文件）

## 1. 范围与方法

全部实验在 `/tmp/fh-r5` 副本进行（`tar` 复制除 node_modules/.git/dist/.data 外全仓，`services/api/node_modules` 与 `tests/integration/node_modules` 符号链接回真仓库；Node v24.22.3）；真仓库内只做只读命令与本报告写入。副本内先复算两摘要确认忠实（与真仓库逐字一致）。遵守 1 CPU / 961MB 限制：**全部测试串行运行，无任何并行**。每次修改后先 grep 源码（及 dist）确认生效再跑测试（吸取第四轮教训）。

实验序（均串行）：基线完整 `npm test` → 稳定性 ×3（仅集成）→ 红例 (c) → 红例 (d) → 补充红例 (c2) → 红例 (e) → 红例 (f) → 恢复全部文件后 `cmp` 逐字节比对 + 完整 `npm test` 收尾。真仓库核对：`git diff 4336b47` 范围清单、openapi required 事实程序化提取、digest 复算、两份 evidence JSON↔log 程序化核对、sha256 链、mtime 时序、门禁现状。

## 2. 逐项结论

### (1) 实现属实 — 通过

- `git diff 4336b47 -- tests/ services/api/scripts services/api/src/http/contract.generated.json` 恰为 4 个文件（harness.mjs +16/-16、contract.test.mjs +2、contract.generated.json 重生成、verify-toolchain.mjs 第四轮已审项）；**`services/api/src/*.ts` 零改动**（app.ts 等实现文件未动，与"服务端本就对所有响应发头"的声称一致）。范围内无其他实质改动。
- `tests/integration/harness.mjs`：**`mandatory` 清单已不存在**（grep 全文件无该字样）。新逻辑（:113-116）：`conditional` 仅 `409 && parsed.code === 'IDEMPOTENCY_IN_PROGRESS' → ['Retry-After']`；必备判定 `if (spec.required || conditional.includes(name)) assert value !== undefined`，对 `declared.headers` 全量循环——即由生成物 `header.required` 驱动。新增 string 头校验（:121-125）：`minLength`/`maxLength`/`pattern`。原有断言无一丢失：Cache-Control no-store（:110）、Retry-After 负向（:130）、≥400 requestId 一致性（:132）均在位——相对旧清单是**严格增强**（新增 X-Request-Id 全状态码必备 + string 长度/pattern 校验，WWW-Authenticate/Idempotency-Replayed 改由 `spec.required:true` 覆盖）。
- 注释与 openapi 事实一致（程序化提取全部 24 个 header 声明）：`Cache-Control` 与 `X-Request-Id` 在全部响应 `required:true`；`WWW-Authenticate` 仅 401（components/Unauthenticated）、`Idempotency-Replayed` 仅 201，均 `required:true`；`Retry-After` 仅 IdempotencyConflict 且为**全文档唯一** `required:false`——与 harness :111-112 注释逐项相符。
- `contract.test.mjs:50-51` 新增 `X-Request-Id?.required === true` 与 `Cache-Control?.required === true` 断言，在位（承重性见 (f)）。

### (2) 变红实验 — 全部按预期变红（副本内，改后 grep 源码+dist 确认生效再跑）

| 实验 | 操作（副本内） | 预期 | 实测 |
|---|---|---|---|
| (c) | `app.ts:46` 改为 `reply.header('Cache-Control','no-store'); if (reply.statusCode >= 400) reply.header('X-Request-Id', req.id);`（onRequest 内）→ build | 集成 14/14 红；2xx 用例报 `缺响应头 X-Request-Id` | **14/14 红、exit 1**。AC-001/003/007/013/014 报 `缺响应头 X-Request-Id (POST /families → 201)` 等（201/200 上下文）；与 changes/004 记载的报文逐字一致。语义注记：onRequest 阶段 `reply.statusCode` 恒为 200，该守卫实际永不触发——即此写法等价于"全部响应不发"，其 14/14 红由新 required 断言（2xx）+ requestId 一致性（4xx）共同承压 |
| (c2) 补充 | 把同一条件 faithful 移入 `onSend` 钩子（真正的"只在 4xx/5xx 发"，2xx 确实无头、4xx 带正确头）→ build | — | **3 绿 11 红、exit 1**，失败全部为 `缺响应头 X-Request-Id`（201/200 上下文）；3 个用例内全部响应均为错误状态码（含全 401 的 AC-002）保持绿——其 4xx 头在位且 requestId 一致，属合法通过。**凡含 2xx 响应的用例（11/14）无一漏网**：第四轮 IR4I-01 描述的"只在错误响应发"缺口确认闭合 |
| (d) | 在 (c) 基础上把 harness 改为 `if (conditional.includes(name))`（去掉 `spec.required ||`） | 约 5 绿 9 红 | **精确 5 绿 9 红、exit 1**：5 个纯 2xx 用例（AC-001/003/007/013/014）转绿；9 个含 4xx 的用例全部报 `requestId 应与 X-Request-Id 一致 … → 401/404/409/422`——新断言确为承重项 |
| (e) | 恢复 app.ts（cmp 验证）后把 openapi 全部 10 处 X-Request-Id `maxLength` 200→5 → `npm run build`（重新生成） | 集成因长度校验红 | **14/14 红、exit 1**，报文 `X-Request-Id 长度应 ≤ 5，实际 36 (… → 201/401/200/404)`——新 string 长度校验由生成物驱动且承重 |
| (f) | 恢复 openapi（cmp 验证）后把 `components/BadRequest` 的 Cache-Control `required` 改 false → build → `npm run test:contract` | contract.test 新断言红 | **3/4 红、exit 1**，报文 `createFamily 400 必须声明必备响应头 Cache-Control`——IR4I-03 补的 Cache-Control required 断言承重；新鲜度用例仍绿（生成物已重新生成，符合分层设计） |

附带观察：在 (d) 状态（无 required 断言）+ (c2) 服务端（仅错误响应发头）的组合下，集成 **14/14 全绿**——即第四轮原 hole 的精确复现。此对照进一步证明新断言正是堵住该 hole 的那一块。

### (3) 证据一致性 — 通过

- 两份 evidence JSON 的 `spec_digest=1725eccf…4346`、`code_digest=268fc33a…13c0` 与真仓库 `python3 tools/check_specs.py --digest / --code-digest TASK-001` 复算值**逐字相同**（副本内复算亦同）；TASKDEF `1f825e0a…` 未变（与就绪审查冻结值一致）。
- `command` 与 log 首行逐字一致；`exit_code=0` 与 log 尾行一致；摘要计数与 log 内 `ℹ pass 4` / `ℹ tests 14 pass 14` 一致。
- sha256 链：`sha256(specs/contracts/openapi.json) = 6c46f349…dc8a9` = `contract.generated.json.sourceSha256` = contract log 回显 `source 6c46f3490f77…`。
- 时间线自洽：contract ts `09:02:37+00:00`（=17:02:37+08）≈ log 尾、duration 1433ms；integration ts `09:02:47+00:00`、duration 9154ms、PG 关闭日志 17:02:46.683；log 内 AC-011 含真实 `canceling statement due to lock timeout`、AC-012 含 `INJECTED-SECRET memberships failure` 触发器行。文件 mtime 序：harness 16:56:54（第四轮审查 16:53 完成之后）→ contract.test 17:02:26 → evidence 17:02:37/17:02:47 → changes/004 17:03:03，与"修复后按最终树重生成"的叙述一致。
- 副本内 `cd services/api && npm test` 两轮（基线与最终恢复后）均 **4/4 + 14/14、exit 0**；最终恢复后 `npm run build` 产出的 `src/http/contract.generated.json`、`dist/http/app.js`、`dist/contract.js` 与真仓库对应文件 **`cmp` 逐字节一致**——真仓库 dist 与 src 同步，入库生成物可重复。

### (4) 稳定性 — 本轮 5 次集成运行全部干净 14/14，一过性现象未复现

副本内集成套件共跑 5 次（全部串行）：基线完整 `npm test` 1 次 + 连续 3 次稳定性 + 恢复后收尾 1 次，**5/5 均 14/14 pass、exit 0、无 cancelled**。第四轮背景中提到的"14 子用例全过但文件级单元失败（无错误信息）"一过性现象在本轮任何一次运行中均未观察到。基于样本（本轮 5 次 + 证据自身 1 次），本轮**未复现**该现象；无法据有限样本断言其不存在，若再现请按第四轮要求附完整诊断。

### (5) 记录与事实一致 — 通过（一处措辞精度见 IR5I-01，非阻断）

- `changes/004-scoped-code-digest.md`："harness.mjs：必备响应头改由生成物的 `header.required` 驱动，删除手工维护的 mandatory 清单"——**现在与代码一致**（第四轮 IR4I-01 的两处不实记载中，变更记录此句已属实；集成证据 note 同句亦属实）。
- 该记录引用的变红实验："(b) 全部响应不发 → 14/14 红"、"(c) …14/14 红，报 `缺响应头 X-Request-Id (POST /families → 201)`"、"(d) 去掉 `spec.required ||` → 5 绿 9 红"——(b)/(c) 字面写法、(d) 均与本轮实测一致（报文逐字吻合）。
- IR4I-03 两项均闭合且经实验证明承重：① Cache-Control `required === true` 断言已加（contract.test.mjs:51，实验 (f) 变红）；② X-Request-Id 1..200 长度现由 harness string 校验兜住（harness.mjs:121-125，实验 (e) 变红；pattern 检查同在位，当前 X-Request-Id 未声明 pattern）。
- "第五轮复核：待填"与"当前文件快照及执行证据：待填"两栏仍待主代理填写（预期内，属收尾序列）。
- IR4I-02（门禁）现状复核：`python3 tools/check_specs.py` 仍 3 红（SLC-001 ready 审查过期 / 证据规约快照过期 / 缺当前代码证据），检查器自测 2 失败——与第四轮记录的待收尾状态相同，属既定收尾序列未执行，非本轮范围。

## 3. Findings

| ID | severity | blocking | status | 一句话 | evidence / 建议修复 |
|---|---|---|---|---|---|
| IR5I-01 | info | 否 | open | changes/004 对实验 (c) 的"14/14 红"对应 **onRequest 内字面守卫**（该阶段 statusCode 恒 200 → 等价"全部不发"）；faithful 的"只在 4xx/5xx 发"（onSend）实测为 **11/14 红**（3 个纯错误响应用例合法绿）。两种读法下 2xx 缺口均闭合，(d) 均证明断言承重 | 副本实测（§2(2)）。建议：主代理填写 changes/004 第五轮结论栏时如实补记两种读法的差异（如"字面写法 14/14；surgical 变体 11/14，纯错误响应用例由 requestId 一致性覆盖"）。无需改代码或测试 |
| IR4I-02（延续，沿用原编号） | medium | 否（收尾必办） | open | 门禁 3 红 + 自测 2 失败 + review-5/tasks.json/slice-readiness/baseline-check 重绑序列未执行——与第四轮完全相同的待收尾状态 | `python3 tools/check_specs.py` 实测（§2(5)）。按第四轮既定序列执行即可，本轮实验已证明模拟重绑后可达 PASS（第四轮 §4） |

无其他发现。本轮未发现新代码缺陷、断言削弱或记录失实。

## 4. Verdict

IR4I-01 的修复**属实且承重**：harness 已真实改为生成物 `header.required` 驱动、手工清单已删、注释与 openapi 事实一致、无任何断言被削弱；四组红例实验（含 faithful 变体与断言剥离对照）证明新断言正是堵住"只在错误响应发 X-Request-Id"缺口的那一块，IR4I-03 两项亦已闭合并验证承重；两份实现证据按最终树重生成，digest/command/exit/时间线/触发器日志全部自洽且与复算一致；生成物与 dist 逐字节可重复；本轮 5 次集成运行稳定全绿。

第四轮唯一阻断项 IR4I-01 = **resolved**。TASK-001 实现层可接受。

**verdict = ready**（针对 IR4I-01 修复及本轮范围）。仓库仍处于第四轮已记录的待收尾状态（IR4I-02）：review-5 证据、tasks.json 重绑、slice-readiness 重绑、baseline-check 重跑、changes/004 两栏填写完成后门禁方可转绿——该序列不影响本 verdict。

## 5. 审查者限制（如实声明）

- 只读审查：真仓库内唯一写入为本报告；未新建任何 evidence 文件（review-5 证据应由实现者据本报告生成）；未执行重绑。
- 全部红例实验在 /tmp 副本完成；副本 node_modules 符号链接共享真仓库依赖（与历轮相同），依赖一致性由 package-lock + 生成物/dist 逐字节比对佐证。
- 稳定性结论基于 5 次串行运行样本，非穷尽证明。
- 未重跑 verify-toolchain、未触及真实登录/真机验收、未评审 openapi 语义质量（均前几轮已覆盖且本轮范围内无变化）。
- 实验 (c2) 为审查员自加的补充实验（brief 之外），其结果仅用于刻画 (c) 字面写法与 faithful 变体的差异，不构成额外要求。

**最终 verdict：ready**

本轮复核冻结值：SPEC=`1725eccf0e90d65c0f0397e6aaa9653f20156e829fdca60e7a0d216727ea4346`；TASK-001 范围代码摘要=`268fc33a97699643ee4be4cf7c223fe722f56a188cfddcb74a0bcf25f54413c0`（TASK_DEFINITIONS=`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`，未变）。
