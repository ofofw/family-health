# SLC-001 就绪重绑审查（CHG-004，第四轮）

- 审查者：独立审查员 claude-sonnet-5-5（跨供应商，与主代理无关），只读审查
- 输入：工作树未提交改动（基线 main@4336b47）+ changes/004-scoped-code-digest.md
- 日期：2026-12-01（所有实验与测试均在 /tmp/fh-rev4 副本上执行；真实仓库只读）

## 一、审查范围与方法

CHG-004 的核心是 `tools/check_specs.py` 的 `code_digest(root, scope)`：非 spec_check 层证据的 code_digest 改为绑定**其所属任务 allowed_paths 范围内**代码清单子集的摘要，并连带契约响应头声明（IR1-04）、verify-toolchain 守卫（IR3-01）与三处措辞同步。本次审查：

1. 复核冻结值：`python3 tools/check_specs.py --digest / --task-digest`，与委托方冻结值逐字比对；
2. 在 /tmp 副本（剔除 node_modules/dist/__pycache__）上做 8 组攻击实验（A），先模拟"重绑 + review-4 摘要修复"得到 PASS 基线再攻击；
3. 运行检查器自测 28 项（B），含一次"把 scope 分支去掉"的实现回退演练验证新测试会变红；
4. 契约语义核对 + 在 /tmp 副本（含依赖）实跑 `npm run build && npm run test:contract && npm run test:integration` 与 `gen:contract` 可重复生成比对（C）；
5. 对照上一轮记录核对规约完整性（D）。

**并发说明**：审查进行期间主代理在同一工作树继续工作——contract/integration 证据于 16:13–16:15（本地时间）被重新生成（绑定 SPEC 1725eccf… / CODE 5357eac6…，与本审查复算值一致），reviews/001-implementation-4.md 在审查后期出现。本报告的结论以 16:55 复核时点为准；主代理此后若改动 TASK-001 范围内文件（如 harness.mjs），范围摘要会随之变化，证据需按最终树再生成一次。

## 二、攻击实验表（A）

基线：/tmp/fh-rev4/attack 副本，重绑 reviews/001-slice-readiness.json 两摘要 + review-3 证据 code_digest 改为 `--code-digest TASK-001` 值 → 门禁 PASS。逐项攻击：

| # | 攻击 | 预期 | 实测 | 成立? |
|---|---|---|---|---|
| a | 新建 apps/android/Main.kt（TASK-002 未来工作区）+ 改 Makefile + 新建 scripts/、ci/、.github/ 文件 | TASK-001 证据不作废 | 门禁持续 PASS（exit 0），无"缺当前代码证据" | ✅ 原硬伤（apps/android 新文件作废 TASK-001 证据，已复现 ×3）确认修复 |
| b | 范围内改 1 字节（src/fingerprint.ts 追加注释；tests/integration/probe.mjs 新建） | 必须作废 | 每次均 `FAIL: TASK-001 缺当前代码证据` ×3（逐条证据），exit 1 | ✅ 响亮失败 |
| c1 | 证据 `task` 改为 TASK-002（其范围 apps/android/、tests/android/ 无文件） | 空范围不能支撑完成 | `缺当前代码证据` + `借用其他任务证据`；`--code-digest TASK-002` 输出空串 | ✅ |
| c2 | 证据 `task` 改为 TASK-999 | 拒绝 | `证据未归属已知任务 evidence/task-001-review-3.json` + `缺当前代码证据` | ✅ |
| d1 | allowed_paths=`["../"]` | 不静默放行 | 解析为父目录 → 范围=全仓（超范围，只会更严）；改定义本身触发 `任务定义已变化，就绪审查过期` + 证据过期。代码清单由 `root.glob` 界定，**无法把仓库外文件纳入摘要** | ✅ 无静默放行 |
| d2 | allowed_paths=`["/etc"]`（绝对路径，仓外） | 不静默放行 | 范围为空 → code_digest=None → `缺当前代码证据` ×3 | ✅ 响亮 |
| d3 | allowed_paths=`["**"]`（通配符） | 不静默放行 | `**` 按字面目录名解析，不存在 → 空范围 → 同上 | ✅ 响亮（无通配符展开语义，想覆盖全仓的写法反而失败） |
| d4 | allowed_paths=`["/tmp/fh-rev4/attack"]`（指向仓库自身的绝对路径） | 等价相对路径 | 与 `../` 同摘要（ef5d5a72…）；定义变化守卫照常触发 | ✅（格式未校验但语义有界，且受任务定义摘要约束） |
| d5 | allowed_paths=全仓目录清单 | 超范围 | 同 d1：定义守卫触发，证据过期 | ✅ |
| e1 | 在范围外（scripts/）新建"真实干活"的脚本文件 | 文档声明：不作废（流程约束非门禁约束） | 门禁 PASS，证据存活——与 CHG-004 明文边界一致 | ⚠️ 已知边界（见 IR4-04） |
| e2 | 把范围内真实源码挪到范围外（cursor.ts 移到 scripts/） | 不应成为逃逸通道 | 范围内发生删除 → `缺当前代码证据` | ✅ 搬迁逃逸不成立 |
| f1 | 范围内目录新增指向范围外目标的符号链接（link.ts → apps/android/Main.kt） | ？ | 该链接进**全量**清单（read_bytes 跟随目标），但 `resolve()` 后逃出前缀 → **范围摘要不含它** → 门禁 PASS，新增不响 | ❌ 静默（见 IR4-03） |
| f2 | 把范围内真实源文件**替换**为指向范围外的有效符号链接 | ？ | 第一次：文件离开范围集合 → 摘要变化 → `缺当前代码证据`（会响一次）；按新摘要重绑后 → PASS；随后**改符号链接目标内容**（apps/android/Main.kt 追加 `export const escapeHatch = true`）→ `cat src/fingerprint.ts` 实证生效源码已含恶意行，门禁仍 PASS | ❌ 一次重绑后永久逃逸（见 IR4-03） |
| f3 | 断链符号链接 | ？ | `is_file()`=False，不进清单，不崩不响 | ⚠️ 目录项变化不可见（低危） |
| g1 | 源文件改名 `.md`（排除后缀） | 摘要不可见 | 文件离开清单 → 第一次作废（×3 FAIL）；重绑后 .md 内容变化不再可见（且 tsc 会编译失败，行为门禁仍在） | ⚠️ 与 f 同族的排除面逃逸 |
| g2 | 只改 dist/（生成物） | 摘要排除（by design） | 门禁 PASS；`code_files` 实测 dist 文件数=0 | ⚠️ 已知边界：门禁从不校验 dist 与 src 的新鲜度，靠 build 可重复生成 + 证据重跑 |
| g3 | 范围内放 `.env-local`、`.gitignore` | 排除规则 | 门禁 PASS（`.env` 前缀/`.gitignore` 名单排除） | ⚠️ 同族 |
| h | spec_check 层证据（baseline-check.json）填垃圾 code_digest + 未知 task | 只绑规约摘要 | 门禁 PASS（exit 0）——`layer != 'spec_check'` 才查代码摘要，与规则 7 分层一致 | ✅ 按设计 |

**小结**：修复目标（a/b/c）全部成立且响亮；allowed_paths 的 `../`、绝对路径、通配符、全仓覆盖均**无静默放行**（要么空范围响亮失败、要么超范围且触发任务定义守卫，且清单永远界内）。不成立的有两类，均为"文件系统层逃逸"：符号链接（f，最严重）、排除后缀/目录（g，与既有设计重叠）。二者都需要绕开正常工作流的刻意操纵，且 git 层面可见（f2 的替换在 `git status`/diff 中是显眼的符号链接变更），与 IR3-07 自我认证属同一信任边界家族，但 f2 值得记录（IR4-03）。

## 三、测试结果（B）

命令：`python3 -m unittest tools.tests.test_check_specs`（/tmp/fh-rev4/testrun 副本）。

1. **重绑前**：Ran 28 tests，**26 pass / 2 fail**。仅 `test_baseline` 与 `test_task_status_evidence_note_change_keeps_digest_and_review` 失败，均为 `['SLC-001 ready审查缺失或过期'] != []`——依赖尚未重绑的真实审查记录，与委托方预期完全一致。
2. **副本模拟重绑**（记录两摘要 → 1725eccf…/1f825e0a…，review-3 证据 code_digest → 5357eac6…）：**28/28 OK**，门禁 `PASS`（exit 0），两行 SHA 与冻结值逐字一致。
3. **实现回退演练**（副本内删掉 `code_digest` 的 scope 分支，恢复重绑基线后运行）：**4 fail**，其中包括两项新测试 `test_scoped_code_digest_ignores_other_paths`（范围外变化不再忽略）与 `test_done_evidence_binds_task_scope`（范围摘要断言失败）。**新测试在实现回退时确实变红**，非空转。
4. 另核实：`test_done_without_evidence` 现同时清空 evidence（不再依赖真实运行态）；`test_task_dependency_blocks_start` 先把前置任务退回 in_progress——两处修正与 CHG-004 记载一致，28 项计数正确。

## 四、契约语义（C）

1. **声明完整性**：解引用后全仓 26 个响应对象（6 个 components/responses 被各操作复用 + 4 个内联成功响应）均含 `X-Request-Id`，全部 `required: true`，schema 一致为 `string, minLength 1, maxLength 200`；`Cache-Control`/`WWW-Authenticate`/`Idempotency-Replayed` 显式 `required: true`；`Retry-After` 保持条件必备（仅 IdempotencyConflict，描述语义）——与 CHG-004 记载逐项相符。
2. **与服务端实现一致性**：`app.ts:31` `genReqId: () => randomUUID()`（36 字符 ∈ [1,200]）；`app.ts:46` onRequest 钩子对所有响应 `X-Request-Id: req.id`；错误体 `errorBody(..., req.id, ...)` 与响应头同值。运行时探针（/tmp 副本实跑）：401（含 `WWW-Authenticate: Bearer`）、400（坏 JSON）、422、未知路径、200 路径全部携带 36 字符 X-Request-Id；400/401 实测 `body.requestId === header`。探针中一次 422 系本审查用例 Idempotency-Key 短于 16 字符（探针侧问题；集成套件真实 201/200 用例通过）。
3. **客户端兼容性**：响应头 `required` 约束的是服务端义务，头为新增，现有客户端无需改动即可工作。CHG-004 中"对客户端只会更严格（必须能接收并建议回传 requestId）"措辞不精确（客户端并无 MUST 义务），属文字瑕疵（IR4-05）。
4. **harness 断言核查**：`tests/integration/harness.mjs` 与 HEAD **逐字节相同（git diff 为空）**——CHG-004"必备响应头改由生成物的 header.required 驱动，删除手工维护的 mandatory 清单"的记载**与事实不符**（IR4-01，阻断重绑批次）。因文件未动，原先手工清单断言一个未丢（401→WWW-Authenticate、201→Idempotency-Replayed、409 IDEMPOTENCY_IN_PROGRESS→Retry-After 照旧），但 `harness.mjs:111` 注释"openapi 的 header 对象未标 required"已因本次 openapi 改动变假。运行态缺口：必备头存在性仍由手工清单驱动，`X-Request-Id` 在 2xx 响应上的存在性无任何运行时断言（4xx 由 `requestId === X-Request-Id` 间接覆盖，声明层由 contract.test.mjs:50 覆盖）——若按 IR4-01 建议实现 header.required 驱动断言则一并消除（IR4-02）。
5. **实跑结果**（/tmp/fh-rev4/apitest 副本，node v24.22.3，依赖复制自真实仓库）：`npm run build` exit 0；`npm run test:contract` **4/4 pass**；`npm run test:integration` **14/14 pass**（真实 PostgreSQL，随机端口，临时目录随测随删）；`npm run gen:contract` 重新生成后与入库 `contract.generated.json` **逐字节一致**（diff 为空）——可重复生成、无手改，佐证生成物新鲜度测试有效。
6. **verify-toolchain.mjs 守卫（IR3-01）**：无参运行 exit 2（用法提示）；副本内对已存在路径运行 exit 2 且文件未被改写；两守卫位于第 8–10 行，先于 createRequire 与任何 spawn——"在任何操作之前执行"属实。真实仓库 evidence/toolchain-001/002.json 未被本审查触碰（mtime 仍为 13:03/14:04）。

## 五、规约完整性（D）

| 核对项 | 结果 |
|---|---|
| `reviews/001-slice-readiness.json` | 与 HEAD 逐字节相同（不在改动清单）→ SDD-F01~03（resolved）、IR2-01~05、IR3-01~07 状态**均未被静默改动** ✅ |
| DEC-003 / DEC-005 / DEC-007 | specs/decisions.json 实测仍 `open / unresolved`；DEC-004/006/008/010 adopted 未变 ✅ |
| AC-001~014 | acceptance.json 全部 28 条状态均为 `specified`，无 upgraded ✅ |
| TASK-002 定义 | `--task-digest` = `1f825e0a…`，与 CHG-003 第二轮冻结值逐字相同 → title/cases/allowed_paths/depends_on 等定义字段零变化 ✅ |
| TASK-001 note | 仍载 IR1-04/IR2-02/IR3-01 三项 open 延后——其中 IR1-04、IR3-01 本次处理，note 待重绑批次更新（预期内） |
| 措辞同步 | AGENTS.md 规则 7、specs/snapshot-inputs.json note、evidence/README.md 三处 diff 与"按任务范围绑定"语义一致 ✅ |
| 当前门禁状态 | 恰为 3 条预期失败：`SLC-001 ready审查缺失或过期`、`TASK-001 证据规约快照过期`、`TASK-001 缺当前代码证据`（后两条来自 review-3；contract/integration 证据已于审查期间重生成并通过摘要校验）——变更中途有意状态，未计为发现 ✅ |

## 六、findings

| ID | severity | blocking | status | evidence（命令/输出摘录） | 建议修复 |
|---|---|---|---|---|---|
| IR4-01 | medium | **true（重绑批次内必须处理）** | open | `git diff tests/integration/harness.mjs` 为空（与 HEAD 逐字节相同）；changes/004-scoped-code-digest.md 却记载"必备响应头改由生成物的 header.required 驱动，删除手工维护的 mandatory 清单"；harness.mjs:111 注释"openapi 的 header 对象未标 required"与新 openapi（26/26 required:true）矛盾 | 二选一，随重绑同批落地：(a) 按记载实现——循环 `declared.headers`，`spec.required === true` 即断言存在（手工清单可删，Retry-After 条件语义保留描述判断），并顺手修正 :111 注释；(b) 不改代码，如实修订 changes/004 该段与注释。选 (a) 会改变 TASK-001 范围摘要，contract/integration 证据需再生成一次（SPEC/TASKDEF 两冻结值不受影响） |
| IR4-02 | low | false | open | harness 仅对 4xx 断言 `requestId === X-Request-Id`（harness.mjs:130）；2xx 的 X-Request-Id 存在性无运行时断言，当前由 app.ts:46 钩子结构保证（本审查探针实证当日行为正确，但无测试钉住） | IR4-01 选 (a) 即自动解决；否则在 harness 对 required 头做存在性断言 |
| IR4-03 | medium-low | false | open | 攻击 f1/f2/f3：范围内新增指向范围外的符号链接不进范围摘要（`resolve()` 逃出前缀，check_specs.py:59-61）；真实源文件替换为范围外符号链接后，一次重绑即永久逃逸——实证 `src/fingerprint.ts` 生效内容变为 apps/android/Main.kt 中的 `export const escapeHatch = true` 而门禁 PASS。git 层面可见，属 IR3-07 同族信任边界 | 在 snapshot-inputs.json note 或 evidence/README 登记该边界；下次触及 tools/ 时加固（如：范围内文件若 `resolve()` 逃出仓库或范围则直接 FAIL，而非静默剔除） |
| IR4-04 | low | false | open（登记为已知边界） | 攻击 e1/g1/g2/g3：scripts/、ci/、.github/、根构建清单内变化及 `.md`/`.env*`/`.gitignore`/`dist` 排除面内变化均不作废任何任务证据——CHG-004 已明文声明为有意边界（"流程约束，非门禁约束"）；搬迁逃逸（e2）不成立 | 维持现状；执行层落实"根级构建/CI 变化由同一变更重跑受影响任务证据"的流程约束即可，无需门禁改动 |
| IR4-05 | info | false | open | changes/004"对客户端只会更严格（必须能接收并建议回传 requestId）"：OpenAPI 响应头 required 是服务端义务，客户端无 MUST；另该记录"当前文件快照及执行证据"栏待填时注意 contract/integration 证据实际生成于 16:13–16:15（审查中途），与"审查后重生成"的叙述顺序略有出入 | 重绑批次填写 changes/004 结论栏时一并修正措辞、如实记载证据生成时序 |

## 七、verdict

**rebind_ready**。核心修复（范围摘要）经 8 组攻击验证成立且响亮，自测 28 项、契约 4 项、集成 14 项全绿，规约零漂移。重绑条件（全部可在同一批次完成，两项冻结摘要值不因条件 1 而失效）：

1. 处理 IR4-01：实现 harness 的 header.required 驱动断言（推荐，顺带关闭 IR4-02）**或**如实修订 changes/004 与 harness:111 注释；
2. `reviews/001-slice-readiness.json` 重绑到 SPEC `1725eccf…` 与 TASKDEF `1f825e0a…`，history 增记本轮（本报告）；
3. 生成 TASK-001 独立审查证据（review-4）；若 IR4-01 选了改 harness，contract/integration 证据按最终树再生成一次，code_digest 取届时 `--code-digest TASK-001` 值；
4. 重跑 `baseline-check` 证据（EV-SPEC-004），更新 README 计数（26→28 项检查器自测）；
5. 填写 changes/004"独立审查结论"与"当前文件快照及执行证据"两栏（含 IR4-05 的时序修正）。

## 八、审查者限制（未做什么）

- 只读审查：未修改真实仓库任何文件、未执行重绑、未生成任何证据；全部实验在 /tmp 副本（cp -r，剔除 node_modules/dist）完成，build/测试/探针均在副本内运行。
- 未在真实仓库运行 `npm run build/test`（避免 contract.generated.json 被 regen 触碰的可辩驳性）；副本内已验证逐字节可重复生成。
- 未重跑 verify-toolchain.mjs 写新证据（真实仓库中未以已存在路径运行；守卫验证用无参与副本内路径）。
- 自我认证边界（IR3-07）仍在：能写文件者可伪造绑定正确摘要的审查记录，本地门禁无法阻止；本报告的两个冻结值依赖主代理如实誊写与外部一行命令核验。
- 符号链接/排除面逃逸（IR4-03/04）仅在摘要层面实证，未构造端到端"逃逸 + 重过集成测试"的完整利用链；未评估 git 钩子或 CI 层的补偿控制。
- 未重新评审基线语义质量、完整 OpenAPI 标准合规、性能/真机行为；检查器自测非安全扫描。
- 审查期间主代理并行工作（证据重生成、reviews/001-implementation-4.md 出现），本报告结论以 16:55 时点复核为准，其后改动不在本审查范围内。

**最终 verdict：rebind_ready**

本轮复核冻结值：SPEC_SHA256=`1725eccf0e90d65c0f0397e6aaa9653f20156e829fdca60e7a0d216727ea4346`，TASK_DEFINITIONS_SHA256=`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`（后者与 CHG-003 冻结值逐字相同，任务定义未变）。
