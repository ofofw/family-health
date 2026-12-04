# TASK-001 实现独立审查 · 第八轮（增量：TASK-003 实现提交 2e0d704 后的同范围证据重绑复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-04 |
| HEAD | aca7ca3（aca7ca34c7dcf47e3d11c9ab5df40e80d989b8e1）；被审实现提交 2e0d704；上轮基线 41487c5 |
| SPEC_SHA256 | f0a03e04a2a8076d9c808a7d0cb9baaa0355f3abd4ba1a351c31f0f5cdb9bc15 |
| TASK_DEFINITIONS_SHA256 | 762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd |
| TASK-001 CODE | 825b790652e4aff45333bf0ef36c808876fe876e32054b2039c72fb0f700255f（与 TASK-003 同范围同值，实算复核一致） |
| 本轮问题 | TASK-001 与 TASK-003 的 allowed_paths 相同（services/api/ + tests/integration/），TASK-003 在范围内实现后，TASK-001 的 contract/integration 证据按规则一次性重绑到新 CODE；第七轮审查记录（绑 CODE 8f7c3ca3…）随之过期。本轮判定：SLC-001 四操作行为是否未变、重跑结果是否与重绑证据一致、能否出具第八轮 ready 使 TASK-001 证据链重新完整。 |
| 结论 | **VERDICT: TASK-001 = ready**（0 阻断；1 info finding IR8I-01） |

命令与输出全文见 [evidence/task-003-review.log](../evidence/task-003-review.log)（与 TASK-003 第一轮共用同一日志，`## 第 n 步` 分节）。

## 1. 实际执行的命令与关键输出

- 摘要复算（第 1 步）：三项摘要与上表一致；`--code-digest TASK-001` 与 `--code-digest TASK-003` 输出相同（同 allowed_paths 子集），符合 CHG-004 口径。
- 范围 diff（第 4 步）：`git diff --stat 41487c5 2e0d704 -- services/api tests/integration` 全清单见日志；与 SLC-001 行为相关的共享文件 diff 逐行复核：
  - `http/routes.ts`：仅两类改动——`validateWrite`/`fastifyPath`/`single` 原样迁入 `http/validate.ts` 改名 `validateIdempotentWrite`（逻辑逐行相同，含空体 400、数组头 invalid、schema 校验聚合），以及 listPatients 的游标判别从 `decodeCursor` 返回值直接使用改为只接受 `decoded.v === 1`。v2 游标在本提交之前不存在（cursor.ts v2 为本提交新增），该改动对 SLC-001 既有请求域是恒等变换、对新域是加性收紧（v2 游标在 listPatients → 422 cursor invalid，正确）。
  - `contract.ts`：toViolations 增加 anyOf/oneOf 子错误过滤与布尔参数字面校验。SLC-001 四操作引用的 schema（FamilyCreate/PatientCreate/PatientPage 等）与参数（pageSize 整数、cursor、Idempotency-Key）均无 anyOf/oneOf、无布尔参数——对 SLC-001 校验输出恒等。
  - `repository.ts`：claimIdempotency 拆开 `!r || r.status !== 'completed'`，新增 `tombstone → 404` 分支。resource_idempotency 只由 SLC-002 的 linkIdempotencyResource 写入（createFamily/createPatient 不链接资源），SLC-001 键不可能出现 tombstone——SLC-001 行为恒等，加性分支供资料级墓碑使用。
  - `errors.ts` / `app.ts`：错误码枚举 +3、新增可选 conflict、errorBody 增加「conflict 只随 VERSION_CONFLICT」门禁、新增 FST_ERR_CTP_BODY_TOO_LARGE → 413 分支、挂载 documentRoutes。SLC-001 四操作不产生 VERSION_CONFLICT/STATE_CONFLICT/PAYLOAD_TOO_LARGE（无 413 路由、无版本操作），响应集合与错误文案不变；本审查员读码核对 + slc001 14/14 实证。
  - `cursor.ts`：新增 v2 类型与 isCursorPayload 判别；v1 结构与签名算法逐行未变。
  - `contract.generated.json`：不在 41487c5..2e0d704 的 diff 中（CHG-006 收口提交 b0619f7 已按同一 openapi.json 重生成，本轮第 2 步逐字节可复现、sourceSha256=sha256(openapi.json) 实算一致）。
- 重跑（第 3 步）：`npm run build && npm test` exit 0 → 契约 4/4 + 集成 25/25（slc001 14 + slc002 11）；`tests/integration/slc001.test.mjs` 在 41487c5..2e0d704 零改动，14 个用例与重绑证据日志具名一致（日志比对与一条提取方式澄清见第 6 步末）。
- 证据核对（第 6 步）：task-001-contract.json / task-001-integration.json 十一字段齐全，spec_digest/code_digest = 当前值，cases = AC-001~014 与任务 cases 一致；与 task-003 同层证据日志逐字节相同（同一次干净检出运行 /tmp/fh-clean @ 2e0d704 的诚实合并重绑，environment 栏如实写明重绑原因）；本审查员独立重跑结果与之完全一致（标题集与计数均比对）。
- 门禁（第 7 步）：`check_specs.py` 仅 `FAIL: TASK-001 缺当前代码证据`（×2）——即 review-7 仍绑旧 CODE 8f7c3ca3…（已核实该 JSON 的 code_digest 值），独立审查层过期、contract/integration 两层已新鲜。本报告即补上的第八轮 independent_review 层；收口把 evidence/task-001-review-8.json（绑当前摘要）挂入 tasks.json 并替换引用后 FAIL 消。

## 2. 逐项结论

1. **假 PASS/假证据检查**：通过。重绑后的两份证据声称 4/4 + 25/25，本审查员在本机独立复得 4/4 + 25/25 且用例标题逐条相同；环境五要素（OS/Node/PG/干净检出 2e0d704/依赖锁定）与 command/timestamp 如实；「日志逐字节相同」与两文件 note 中「同一次运行」的声明互证，不是拼凑。
2. **SLC-001 行为未变**：成立（读码 + 实证，见 §1 范围 diff 逐文件结论；slc001 14/14 具名通过，AC-001~014 全覆盖）。
3. **审查记录时效**：review-7（第七轮）绑旧 CODE，按 workflow.md「修复后即过期、仅作追溯」处理正确；tasks.json note 已如实写明「第八轮增量独立审查待出具（review-7 绑旧摘要已过期，仅作追溯）」——无冒充。
4. **AC 状态**：AC-001~014 仍为 specified，未冒充 verified；身份仍为测试夹具（DEC-005 未决）。

## 3. Findings

| ID | severity | blocking | status | 摘要 |
|---|---|---|---|---|
| IR8I-01 | info | 否 | open | 畸形 URL（无效百分号编码）绕过统一错误处理、返回 Fastify 原生 400（缺必备响应头、非 Error 契约体）为 41487c5 起既有行为；2e0d704 的 app.ts 改动未触及该路径（无 frameworkErrors 配置），本轮探针实测复现（详见 TASK-003 第一轮 IR3-01 的证据与建议）。不在本轮增量引入，随 IR3-01 一并修复即可，不影响本轮 ready。 |

第二轮以来的 open 非阻断项维持不变：IR2-02（缓存键无回归断言，固有限制）、IR4-04 与 IR5-04（范围外/排除面不作废，有意边界）、IR7I-03（生成器 deref 丢弃 $ref 同级键，接受为既有语义）。本轮不新增同族项。

## 4. Limitations

- 本轮为增量复核：只深审 41487c5→2e0d704 的 diff 与 SLC-001 行为等价性；SLC-002 新增代码的完整审查见 reviews/003-implementation.md（同一审查员同轮出具）。
- 重绑证据的运行环境（干净检出 /tmp/fh-clean @ 2e0d704）由证据 JSON/日志自述 + 本机重跑一致性佐证；本审查员未复核 /tmp/fh-clean 目录本身（临时目录，已不存在）。
- 门禁 `FAIL: TASK-001 缺当前代码证据` 在本审查时点真实存在，失败源是等待本报告的收口动作而非实现/契约/测试；收口未完成则下一轮以门禁输出为准重新评估。

## 5. 结论

SLC-001 四操作在 2e0d704 中行为未变（迁移助手逐行等价、加性收紧均有明确依据、共享文件改动对 SLC-001 请求域恒等），slc001 14/14 具名通过，重绑后的 contract/integration 证据与独立重跑一致且绑定当前摘要。**VERDICT: TASK-001 = ready**；收口需新建 evidence/task-001-review-8.json（绑定 SPEC f0a03e04… / CODE 825b7906…，引用本报告与本日志）并更新 specs/tasks.json 的 evidence 列表与 note，届时门禁 FAIL 应清零。
