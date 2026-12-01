# CHG 004 代码快照按任务范围取摘要、契约声明必备响应头

变更ID与原因：CHG-004。TASK-001 完成收口后验证发现流程硬伤：证据的 `code_digest` 绑定**全仓库**代码清单，TASK-002 一旦在 `apps/android/` 放入任何文件，门禁立刻报 done 任务 “缺当前代码证据”（已实际复现 ×3）。这使多任务并行在流程上不可能成立。用户在三个选项中选择 **A：按任务 allowed_paths 范围取代码摘要**。

用户指令或工程依据：用户决策（“CHG-004 的 code_digest 选 A”）；AGENTS.md 规则 7、规则 6（规约改变须记录、旧证据失效）；顺带收口 TASK-001 审查遗留的规约侧事项 IR1-04（契约未声明 X-Request-Id）与 IR3-01（verify-toolchain.mjs 缺省路径覆盖历史证据），避免再开一轮仅为此二项的重绑。

原行为与新行为：
- `tools/check_specs.py`：`code_digest(root)` 全量 → `code_digest(root, scope)`；非 spec_check 层证据的 `code_digest` 必须等于**其所属任务 allowed_paths 范围内**代码清单子集的摘要。范围内没有任何文件时返回 None → “缺当前代码证据”（空范围不能支撑完成）。证据 `task` 不存在 → “证据未归属已知任务”。CLI 新增 `--code-digest [TASK-ID]`（无参=全量）。`--digest`、`--task-digest` 不变。
- 边界（有意为之）：范围外的变化——其他任务目录、根构建清单/锁文件、`scripts/`、`ci/`、`.github/`——**不再**作废某任务的证据；本任务范围内任何文件变化照样响亮失败。根级构建/CI 变化若影响某任务，应由同一变更一并重跑该任务证据（流程约束，非门禁约束）。
- `tools/tests/test_check_specs.py`：夹具改为复制真实 `evidence/`、`services/`、`tests/`（忽略 node_modules/dist/.data）与根文件，使 done 任务证据能在夹具内核验；新增 2 项：范围摘要忽略范围外变化/范围内变化必作废/空范围为 None；done 任务三层证据绑定范围摘要、范围外新增文件不误伤、范围内改动即 “缺当前代码证据”、证据归属未知任务被拒。`test_task_dependency_blocks_start` 先把前置任务退回 in_progress（不再依赖真实运行态）；`test_done_without_evidence` 同时清空 evidence。26 → 28 项。
- `specs/contracts/openapi.json`（IR1-04）：新增必备响应头 `X-Request-Id`（string 1..200，与 Error.requestId 一致）于全部 10 个响应（6 个 components/responses + 4 个内联成功响应）；`Cache-Control`、`WWW-Authenticate`、`Idempotency-Replayed` 显式 `required: true`（原先必备性只在描述里）；`Retry-After` 保持条件必备（仅 IDEMPOTENCY_IN_PROGRESS，描述语义）。
- `tests/integration/harness.mjs`：必备响应头改由生成物的 `header.required` 驱动，删除手工维护的 mandatory 清单；`contract.test.mjs` 新增“每个响应声明必备 X-Request-Id”断言。服务端实现（`services/api/src`）**无需改动**——它本就对所有响应发送 X-Request-Id。
- `services/api/src/http/contract.generated.json`：由 `gen-contract.mjs` 重新生成（不可手改）。
- `services/api/scripts/verify-toolchain.mjs`（IR3-01）：输出路径改为必填且不得已存在，两项守卫在任何操作之前执行；无参/覆盖均 exit 2。
- `AGENTS.md` 规则 7、`specs/snapshot-inputs.json.note`、`evidence/README.md`：同步“按任务范围绑定”的措辞。

影响的RQ、INV、SLC、operationId、AC、TASK：不改变任何 RQ/INV/AC 的期望与状态（AC-001~014 仍为 specified：集成证据使用夹具身份，不代表真实登录或真机验收）。契约只新增响应头声明与 required 标记，不改 operationId、参数、状态码、正文 schema 或示例。响应头 required 是**服务端义务**；客户端可忽略未知头、无需改动，建议在排障日志中记录 requestId（IR4-05 措辞修正）。TASK-001 的三层证据因规约摘要变化与范围内代码变化（生成物、脚本）而失效，需重生成；TASK-002 定义不变。

是否改变共享/删除/费用/首版范围及已有授权依据：否。

数据迁移、兼容、异步任务与回退影响：无数据、无迁移。规约摘要变化一次（82fffdbb… → 本次值）；TASK-001 的范围摘要取代原全量摘要。回退 = 恢复全量 `code_digest`（会重新引入多任务互斥问题）。

需要重验或失效的证据：
- `reviews/001-slice-readiness.json`：重绑到本次 SPEC 与（未变的）TASKDEF 摘要，经独立审查。
- `evidence/task-001-{contract,integration,review-3}.*`：过期（绑定旧 SPEC 与全量 CODE）。contract/integration 同名重生成（旧版本见 git 历史）；review-3 原样保留仅追溯，对本次 TASK-001 范围内改动做一轮窄范围独立审查（review-4）。
- `evidence/baseline-check.*`：重跑（EV-SPEC-004）。

独立审查结论、遗留问题：
- 就绪重绑审查（claude-sonnet-5-5，跨供应商，`reviews/001-slice-readiness-4.md`）：verdict **rebind_ready**。8 组攻击实验：范围外放文件不再作废（原硬伤修复成立）、范围内 1 字节改动响亮失败、空范围/未知任务归属被拒、`../`/绝对路径/通配符/全仓覆盖均无静默放行、spec_check 层只绑规约摘要；回退演练（删 scope 分支）两项新测试变红；副本模拟重绑后 28/28 + 门禁 PASS；契约 26/26 解引用响应含 required X-Request-Id，与 app.ts 的 randomUUID() 一致，`npm test` 18/18。
  - **IR4-01（阻断，已解决）**：本记录与集成证据 note 声称 harness 已“改由 header.required 驱动”，但该文件相对 4336b47 **零改动**——主代理首次写改动的脚本在后续断言失败时整体未落盘，而记录与 note 已先行声称。已真实现（见上）并做变红实验：(b) 全部响应不发 X-Request-Id → 14/14 红；(c) **仅在 4xx/5xx 发** X-Request-Id → 14/14 红，报 `缺响应头 X-Request-Id (POST /families → 201)`（审查员实证的 2xx 缺口已闭合）；(d) 去掉 harness 的 `spec.required ||` → (c) 场景回到 5 绿 9 红，证明新断言承重。
  - IR4-02（low）：2xx 的 X-Request-Id 存在性此前无运行时断言 → 随 IR4-01 修复解决。
  - **IR4-03（medium-low，open，排入下一批规约变更）**：范围内文件换成指向范围外的符号链接后，`resolve()` 使其逃出范围摘要，一次重绑后改目标内容不再作废。计划：代码清单拒绝符号链接（命中即“缺当前代码证据”并列出路径），范围判定改用词法路径；补测试。
  - IR4-04（low，登记为已知边界）：`scripts/`、`ci/`、`.github/`、根构建清单与排除面（`.md`/`.env*`/`dist` 等）内变化不作废任何任务证据——即上文有意边界；搬迁逃逸属流程约束。
  - IR4-05（info）：客户端义务措辞已修正（见上）。
- TASK-001 第四轮窄范围实现审查（claude-sonnet-5-5，`reviews/001-implementation-4.md`）：verdict **blocked**（IR4I-01 即 IR4-01 的实现侧表述）。通过项：生成物 3 轮逐字节可重复、26 个响应 required 标记逐项对应、手工清单断言未少、app.ts 钩子对所有响应发送 X-Request-Id、移除后 9/14 红、contract.test 新断言会红、两份证据摘要与复算一致、verify-toolchain 守卫 exit 2 且先于 PG、IR1-01~06/IR2-01 修复完好。IR4I-03（low）：Cache-Control 的 required 标记未断言、X-Request-Id 1..200 长度无运行时校验——均已补（contract.test 新增 Cache-Control required 断言；harness 对 string 头校验 minLength/maxLength/pattern）。
- TASK-001 第五轮复核（claude-sonnet-5-5，`reviews/001-implementation-5.md`）：verdict **ready**（IR4I-01 resolved）。harness 已无 mandatory 清单，必备判定由生成物 `header.required` 驱动，注释与 openapi 24 个 header 声明逐项一致（Retry-After 是全文档唯一未标 required 者），旧断言无一丢失，`services/api/src/*.ts` 零改动。变红实验（副本）：(c) onRequest 钩子加 `statusCode >= 400` 守卫 → 14/14 红，2xx 用例报 `缺响应头 X-Request-Id (POST /families → 201)`；(c2) faithful 的 onSend 变体（真正只在错误响应发）→ 3 绿 11 红，凡含 2xx 的用例全红，3 个纯错误响应用例合法绿；在 (d) 状态 + surgical 服务端组合下精确复现第四轮原漏洞（14/14 全绿），证明新断言正是堵口那块；(d) 去掉 `spec.required ||` → 5 绿 9 红；(e) X-Request-Id maxLength 200→5 → 14/14 红（`长度应 ≤ 5，实际 36`）；(f) Cache-Control required→false → contract.test 3/4 红。证据摘要与复算逐字相同、log 自洽、mtime 序（harness 16:56 → 证据 17:02 → 本记录 17:03）吻合；副本集成 5 次连跑 14/14。IR5I-01（info）：(c) 的“14/14 红”对应字面守卫（onRequest 阶段 statusCode 恒 200，等价全部不发），faithful 变体为 11/14 红——两种读法下缺口均闭合，已在此补记。IR4I-02（待收尾状态）随本节完成收口。

当前文件快照及执行证据：冻结并经独立审查的值——SPEC_SHA256=`1725eccf0e90d65c0f0397e6aaa9653f20156e829fdca60e7a0d216727ea4346`，TASK_DEFINITIONS_SHA256=`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`（未变），TASK-001 范围代码摘要=`268fc33a97699643ee4be4cf7c223fe722f56a188cfddcb74a0bcf25f54413c0`（取代原全量摘要 1eba3783…；本轮中途值 5357eac6… 对应 harness 未落盘的树，已作废）。
本变更触及文件：`AGENTS.md`、`specs/contracts/openapi.json`、`specs/snapshot-inputs.json`、`tools/check_specs.py`、`tools/tests/test_check_specs.py`、`tests/integration/harness.mjs`、`tests/integration/contract.test.mjs`、`services/api/src/http/contract.generated.json`、`services/api/scripts/verify-toolchain.mjs`、`evidence/README.md`、本文件。
证据：`evidence/task-001-{contract,integration}.{json,log}` 按最终树重生成（4/4、14/14；生成于 2026-12-01T09:02:37+00:00）；`task-001-review-4.*`（blocked，仅追溯）与 `task-001-review-5.*`（ready，被 TASK-001 引用）；`baseline-check-003.*` 归档、`baseline-check.*` 重跑（EV-SPEC-004：PASS + 28/28）；`reviews/001-slice-readiness-4.md`、`reviews/001-implementation-{4,5}.md`；`reviews/001-slice-readiness.json` 重绑（history 追加 CHG-004，IR4-01/02/05 与 IR5I-01 resolved，IR4-03/04 open 非阻断，IR3-05 改延至 CHG-005）；`specs/tasks.json` 仅运行态字段（TASK-001 evidence 指向 review-5、note 更新）。
执行记录（+08:00）：contract/integration 证据首次重生成 16:02–16:03 与 16:13–16:15（绑定 5357eac6…，当时 harness 改造未落盘——即 IR4-01）；harness 修复 16:56；证据按最终树重生成 16:59–17:02（268fc33a…）；第五轮复核 17:13；重绑与 baseline-check 17:24。命令：`cd services/api && npm test` → 4/4 + 14/14；`python3 tools/check_specs.py` → PASS；`python3 -m unittest tools/tests/test_check_specs.py` → 28/28。服务器复跑（腾讯云 OpenCloudOS 9.4，非 root 用户 fhdev，Node v24.22.3）：main@5449ee7（本变更提交）经 `git push ssh://root@1.15.62.20/opt/family-health main` 落地后以 `/root/fh-deploy.sh` 执行 `npm ci`（npmmirror）×2 + `npm test` → 契约 4/4、集成 14/14，exit 0，11.8s；日志 `/home/fhdev/fh-smoke.log`。说明服务器工具链可复跑本仓库测试（首次在 main@4336b47 上以 root 运行时 PostgreSQL 拒绝启动，改为 fhdev 后通过）。
