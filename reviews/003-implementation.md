# TASK-003 实现独立审查 · 第一轮（SLC-002 操作 1–10：上传会话、原件保存、资料与回收站）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理；未读实现者对话，只按 AGENTS.md 阅读顺序读规约后读实现与测试） |
| 日期 | 2026-12-04 |
| HEAD | aca7ca3（aca7ca34c7dcf47e3d11c9ab5df40e80d989b8e1，证据提交）；实现提交 2e0d704；上轮基线 41487c5 |
| SPEC_SHA256 | f0a03e04a2a8076d9c808a7d0cb9baaa0355f3abd4ba1a351c31f0f5cdb9bc15 |
| TASK_DEFINITIONS_SHA256 | 762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd |
| TASK-003 CODE | 825b790652e4aff45333bf0ef36c808876fe876e32054b2039c72fb0f700255f（与 TASK-001 同范围同值） |
| 审查范围 | services/api/（SLC-002 操作 1–10 实现、存储端口、媒体检查、清除任务、契约校验层）+ tests/integration/（harness、contract、slc001、slc002）+ evidence/task-003-*；操作 11–17 属 TASK-004，仅核对未越界实现 |
| 结论 | **VERDICT: TASK-003 = ready**（0 阻断；1 medium + 2 low + 4 info，见 §3） |

命令与输出全文见 [evidence/task-003-review.log](../evidence/task-003-review.log)（本报告 §编号即该日志的 `## 第 n 步` 分节）。

## 1. 实际执行的命令与关键输出

- **摘要复算**（第 1 步）：`--digest` / `--task-digest` / `--code-digest TASK-003` / `--code-digest TASK-001` 输出与本表三项摘要逐字符一致；`git status --short` 仅审查日志一个未跟踪文件，受跟踪文件全干净（services/api/dist 与 node_modules 被 .gitignore 忽略且不影响摘要）。
- **生成物可复现**（第 2 步）：Node v24.22.3；`node scripts/gen-contract.mjs` 后 `git diff --exit-code src/http/contract.generated.json` exit 0（逐字节）；生成物 `sourceSha256 = 66f43b22b652…` = `sha256sum specs/contracts/openapi.json` 实算值。
- **构建 + 全量测试**（第 3 步）：`npm run build && npm test` exit 0；契约 4/4、集成 25/25（slc001 14 + slc002 11），25 个用例标题与 evidence/task-003-integration.log 逐条相同（第 6 步末有比对记录与一条提取方式澄清），非伪造证据。
- **实现读码**（第 4 步前后）：通读 http/documents.ts（479 行，核心）、http/app.ts、http/routes.ts、http/validate.ts、db/documents.ts（580 行）、db/repository.ts、db/migrations.ts、media/inspect.ts、storage/{port,localfs}.ts、maintenance/purge.ts、cli/purge.ts、errors.ts、cursor.ts、contract.ts、fingerprint.ts、db/tx.ts、auth.ts、index.ts，并逐操作对照 openapi.json 的 10 个已实现操作（17 个 SLC-002 操作中其余 7 个为 TASK-004，src 内无任何处理器/占位路由冒充实现——契约生成物含全部 21 个操作属生成管线既定语义）。
- **变异验证**（第 5 步，临时 `git worktree` /tmp/fh-mut-review @ aca7ca3，含 node_modules 副本；完成后 worktree 已删除、主工作区核对干净）：
  - MUTATION-1：`documents.ts:243` 的 sha256 比对改 `if (false)` → slc002 10/11，**AC-108「字节不符不落库」失败**（摘要不符案例被捕获）。测试变红能力成立。
  - MUTATION-2：`app.ts:31` 去掉 conflict 仅随 VERSION_CONFLICT 的门禁 → 11/11 仍过。原因：conflict 在源头只由 `ApiError.versionConflict` 附带（errors.ts:74-76），单层去门禁不可观察——属防御性双保险。
  - MUTATION-2b：改 `errors.ts stateConflict()` 让 STATE_CONFLICT 也携带 conflict → 11/11 仍过（app.ts 门禁把 conflict 丢弃，同为单层变异）。
  - MUTATION-2c：2b+2 两层同改 → 10/11，**AC-108 Content-Type 用例失败**（其 `assert.equal(other.body.conflict, undefined)` 断言捕获，slc002.test.mjs:314）。即「conflict 只随 VERSION_CONFLICT 返回」的语义被测试钉住，但需两层同改才显红；两层冗余是合理设计，记录供知悉。
- **畸形 URL 探针**（第 4 步末）：内存桩 buildApp + `app.inject`，`GET /families/%zz` → 400、响应体为 Fastify 原生 `{"error":"Bad Request","code":"FST_ERR_BAD_URL","message":"'/families/%zz' is not a valid url component","statusCode":400}`，**无 Cache-Control、无 X-Request-Id**（详见 IR3-01）。
- **证据核对**（第 6 步）：task-003-contract.json / task-003-integration.json 十一字段齐全（id/layer/task/spec_digest/code_digest/cases/command/exit_code/output_path/timestamp/environment），绑定当前两项摘要；cases = AC-101/107/108/113/114/117/118 与 tasks.json TASK-003.cases 完全一致；task-001-contract/integration 已重绑同一摘要且与 task-003 两条日志逐字节相同（同一次干净检出运行的诚实合并重绑）；integration 日志 25 ✔ + `pass 25 / fail 0`，contract 日志 4 ✔ + `pass 4 / fail 0`。
- **增量范围**（第 4 步）：`git diff --stat 41487c5 2e0d704 -- services/api tests/integration` 新增 db/documents.ts、http/documents.ts、http/validate.ts、media/inspect.ts、maintenance/purge.ts、cli/purge.ts、storage/*、migrations v2、slc002.test.mjs；改动 contract.ts（anyOf 过滤 + 布尔参数）、cursor.ts（v1/v2）、repository.ts（墓碑 + linkIdempotencyResource）、errors.ts（枚举 +3 与 conflict）、app.ts（conflict 门禁、413 兜底、挂载 documentRoutes）、routes.ts（助手迁移 + 仅收 v1 游标）、harness.mjs（SLC-002 夹具，契约驱动校验保留并加强）、两份 package.json（测试串行化）；`slc001.test.mjs` 零改动；`contract.generated.json` 相对 41487c5 未在 diff 中（CHG-006 收口时已重生成）。证据提交 aca7ca3 相对 2e0d704 只动 evidence/ 与 tasks.json。
- **门禁**（第 7 步）：`python3 tools/check_specs.py` → 仅 `FAIL: TASK-001 缺当前代码证据`（×2），为等待本轮报告的中间态（TASK-001 review-7 绑旧 CODE 8f7c3ca3…，已核实其 JSON 摘要值）；TASK-003 无 FAIL（in_progress 已挂证据对当前规约与代码全部新鲜）。`python3 -m unittest discover -s tools/tests -v` → 35/36，唯一失败 `test_baseline`（夹具断言全绿，与门禁同一中间态所致），与预期一致。

## 2. 逐项结论（处理顺序、语义、边界）

1. **处理顺序**：成立。鉴权 401 在 onRequest 且先于 body 解析（app.ts:51-57）；JSON 语法 400（catch-all parser 语法错误→400，validateIdempotentWrite/validateJsonBody 空体→400）→ 家庭资格 404（requireMembership）→ 对象可见性 404（getVisible*/lockVisible* 统一按「不存在/他家庭/回收站」null）→ 字段/查询校验 422（聚合一次 violations）→ 幂等占用/重放 409 或 201/200 → 版本/状态冲突 409（updateDocument 中 accept/dismiss 前置状态 422 先于 expectedVersion 409，AC-113 用例实证）→ 写入。createUploadSession 的预设患者 404 在 422 聚合抛出前判（可见性先于字段校验，与契约描述一致）。
2. **响应形状**：成立。toSession/toSummary/toDetail 字段集合与 UploadSession/DocumentSummary/Document schema 逐字段核对（无契约外字段；`duplicateOf/duplicates/duplicateLink/observations/recognition.task` 按 TASK-003 阶段置空值，schema 允许）。每个响应（含 413/422/503）由 onRequest 钩子统一带 `Cache-Control: no-store` 与 `X-Request-Id`；错误体 code/message/requestId 来自固定 MESSAGES 表，violations 只含 field+reason（枚举 5 种、maxItems 20 切片于 errors.ts:60），conflict 只含 resource/id/expectedVersion/currentVersion 且只随 VERSION_CONFLICT（errorBody 门禁 + 变异 2c 实证）。503/存储故障路径实测不回显底层信息（状态机用例断言不含 EACCES/路径；app.ts:74 的 err 对象只进日志不进响应）。原件 200 为 `Cache-Control: private, no-store` + 带引号 sha256 ETag + content-type=mediaType + content-length=sizeBytes（documents.ts:392-395），与 getOriginalContent 契约一致。
3. **幂等语义**：成立。作用域 (accountId, operation, familyId, key) 与 x-idempotency.scope 一致（createFamily NIL_UUID 占位）；fingerprint 为递归键排序的 JSON 指纹（键序无关、文本不规范化）；同键同载荷重放返回原状态码与对象 ID 且附 Idempotency-Replayed；异载荷 409 IDEMPOTENCY_CONFLICT；并发同键经唯一索引 + `lock_timeout 3s` → 409 IDEMPOTENCY_IN_PROGRESS + Retry-After: 1（repository.ts:126-155）；重放前必先过当前资格校验（authorizationBeforeReplay，含 createFamily 重放重验所建家庭、restoreDocument 重放重验资料存在，清除后同键 404 不重建——墓碑由 claimIdempotency 与 purge 墓碑化共同实现，AC-114 实证墓碑与「旧键重放不重建」）。**Idempotency-Key 自身格式**（16–128、`[A-Za-z0-9._:-]`）由契约 schema 经 validateParam 校验（contract.test.mjs 第 4 项边界实证）。
4. **completeUpload**：成立。无幂等键；sub-app 内流式 parser 不缓冲；Content-Type 必须等于声明（不符 422 + failed(media_type_mismatch)）；Content-Length 预检与流内计数双保险超限 413 + connection close + failed(size_mismatch)；长度→sha256→可解码性（魔数/头结构/PDF 页数）→任一失败 discard 临时文件、不建资料、会话 failed 带六种 failureReason 之一（AC-108 八个案例逐一断言原因、无对象、无临时文件、列表不变，retry 或声明不可接受时结果一致）；校验通过先 commit 存储对象（同 fs rename 原子、sha256 寻址、同字节共享对象）再同事务写 SourceFile/Document(version 1、active、预设字段 confirmed、确认人=上传者)/会话 saved；存储失败 503 + failed(storage_unavailable) 可同会话重试（状态机用例实测 503→恢复→200）；同字节重放 Upload-Replayed=true 返回同一资料（AC-101/107 实测不重复落库），异字节 409 且响应不含 conflict、不回显资料 ID（AC-108b 实测）；已取消/已过期 409；并发提交经 `for update` 串行化、同字节 replayed / 异字节先到者胜（第二事务锁内判定，documents.ts:273-294）。会话状态机：pending→uploading→saved；cancelled 终止；24h 到期惰性 expired（expireIfDue）；到期 30 天清除含未惰性标记的 pending 会话（purgeExpiredUploadSessions 按 `status<>'saved' and expires_at<now()-30d`，状态机用例实测清除后同键为新会话）。
5. **updateDocument**：成立。PATCH + expectedVersion；每字段一个 action 由 DocumentPatch 的 oneOf const 枚举在 schema 层强制（未知 action/未知字段/空 patch 均 422）；set 任意状态→confirmed+确认人/时间、候选清空；accept/dismiss 只允许 pending 且有候选否则 422（撤回已确认值用 clear，AC-113 实证 422 先于版本冲突且不消耗版本）；clear 任意状态→pending、值/候选/确认记录清空、patient 变待归档；patient set 目标必须是本家庭患者否则 404（他家庭与不存在不可区分，AC-113 实测 404 且不变更）；非法日历日期 2026-02-30 → 422 date invalid（day 精度显式真实日历校验，月/年精度由 schema pattern 校验）；成功 version+1 并记录操作人。
6. **deleteDocument / restoreDocument / 回收站**：成立。软删除 status→deleted、deletedAt、purgeAt=deletedAt+30d（精确 30×24h 断言）、记录操作人；expectedVersion 查询参数必填（缺 422 required、不符 409 带 conflict）；删除后详情/原件/修改/再删统一 404 且与不存在不可区分（AC-114 实测响应体逐字段一致）；默认列表不列出、`status=deleted` 列出回收站摘要（含 purgeAt）；恢复幂等（同键同载荷重放返回原响应、不再 bump 版本）、version+1、deletedAt/purgeAt 清空、原件引用原样；在档资料恢复 404；清除任务（批 500、`for update skip locked`、每批独立事务、先删 documents（document_sources 级联）再删孤儿 source_files、对象删除在提交后尽力而为、共享 storage_key 的对象被其他资料引用时保留）实测清除后不可恢复 404、原件对象删除、幂等键变墓碑。
7. **listDocuments v2 游标**：成立。绑定 accountId/familyId/pageSize/全部六个过滤条件的 sha256 摘要/首屏快照上界/TTL 24h；HMAC-SHA256 严格 base64url；排序在档 (createdAt,id) 降序、回收站 (purgeAt,id) 升序与契约一致；翻页实测无重复无遗漏且与全量顺序一致；篡改/跨账号/跨家庭/换过滤条件/换页大小/重复参数一律 422 `cursor invalid`（实测六种）；过滤参数非法（枚举/布尔/范围/patientId+unassigned）422 带正确字段路径；patientId 不属本家庭 404。`listPatients` 只收 v1、`listDocuments` 只收 v2（互相不可用由版本判别字段保证，代码核实；直接用例未见，见 IR3T-02）。
8. **跨家庭隔离与家庭共同可见**：成立。乙用甲的会话/资料/原件 ID 全操作统一 404 且与 ghost 不可区分、甲资源零改动（状态与版本断言）；异账号同键同载荷是各自家庭的新对象不是重放、甲本人同键仍是重放（AC-118）；撤销资格后旧会话不能再提交/读，且有效成员仍可完成该会话（AC-118 末段，资格线性化边界成立）；乙可读/改/删/恢复甲的资料并各记录操作人（created_by/patient_confirmed_by/updated_by/deleted_by/restored_by 逐一断言，AC-117）。
9. **SQL/迁移**：成立。三处数据修改 CTE（insertDocumentWithSource/applyDocumentPatch/transitionDocument）主查询都只读 CTE 的 RETURNING 输出（`from doc d` / `from updated d`，db/documents.ts:379-396/484-491/499-516）；直接 update…returning 的会话语句带别名 s 且无跨语句读已写表的路径。迁移 v2 的 check 约束（failure_reason↔failed、document_id↔saved、deleted 三元组、confirmed↔value 非空）与状态机互相印证；db check 上限（fileName 255、title 200、institution 120、declared_size ≤ 50MiB）与契约 schema 一致。
10. **测试质量**：成立。期望全部来自 AC 的给定/当/则（11 个用例标题与 AC-101/107/108/113/114/117/118 逐条对应，另有会话状态机与游标两个支撑用例）；断言副作用而非只看状态码：DB 计数用增量快照（documentCounts before/after）、存储对象集合、临时文件计数、逐字节原件比对、行级操作人字段；harness 的逐响应契约校验仍由生成契约驱动（状态码在契约内、schema 校验、必备响应头由 header.required 驱动、Cache-Control 常量按契约、二进制仅限 schema=null 的 200、Retry-After 仅 IDEMPOTENCY_IN_PROGRESS）；测试隔离用共享 harness + 增量计数，无绝对值耦合；无同义反复（如 `assert.deepEqual(counts, {...before, uploadSessions: before.uploadSessions})` 是断言零写入的有意写法）。变异验证见 §1。
11. **越界检查**：成立。TASK-004 的 7 个操作无处理器、无占位路由；识别仅建模（recognition_status 枚举 + needsReview 注释预留 observations 分支）；FOLDED_SQL=`false` 显式标注本切片无折叠；无凭证、无外部依赖引入（package.json 依赖未变，node_modules 未新增；credential 扫描无命中）。

## 3. Findings

| ID | severity | blocking | status | 摘要 |
|---|---|---|---|---|
| IR3-01 | medium | 否 | open | **畸形 URL 绕过统一错误处理**：无效百分号编码（如 `/families/%zz`）触发 Fastify 框架层 FST_ERR_BAD_URL，不经 setErrorHandler/setNotFoundHandler（app.ts 未配置 frameworkErrors；fastify v5 fastify.js:689 走 options.frameworkErrors 分支），实测返回原生 400：缺必备 `Cache-Control: no-store` 与 `X-Request-Id`，响应体非 Error 契约（code 在枚举外、message 回显请求路径、多 error/statusCode 字段）。**41487c5 起既有行为，非 2e0d704 引入**；不泄露业务数据（仅回显攻击者自带的路径文本），故不构成阻断。建议：buildApp 配置 `frameworkErrors` 把 FST_ERR_BAD_URL 映射为 ApiError.badRequest()（400 BAD_REQUEST + requestId + no-store），并补一条 harness 用例。 |
| IR3-02 | low | 否 | open | **`verifying` 会话状态不可达**：领域文本与契约描述状态机 pending→uploading→verifying→saved，实现只有 pending→uploading→saved（transitionSession/RETRYABLE 支持 verifying 但无代码写入）。流式校验在同一请求内完成，轮询客户端只能观察到 uploading。无任何可观察契约响应要求出现 verifying（枚举包含即可），不阻断；建议要么在校验阶段前落一次 verifying（可观察性更好），要么在切片文本注明 verifying 为保留态，避免后续客户端按「必见 verifying」实现轮询。 |
| IR3-03 | info | 否 | open | **竞态路径上的孤儿存储对象**：completeUpload 在第二事务（加锁后）因并发取消/到期/资格撤销而回滚时，已 commit 的存储对象无任何 source_files 引用（临时文件无残留、测试已断言；孤儿对象不可经任何 API 访问，仅占空间）。maintenance/purge.ts 头注释已声明 `storage.list()` 巡检接口预留、本切片未启用。可接受的工程边界；建议在启用 GC 巡检前保持该注释与任务清单同步。 |
| IR3-04 | info | 否 | open | **restoreDocument 重放在资料被再次删除后仍返回缓存的 200**（只要资料行未被清除）：契约原文「同键同请求重放返回原响应（仍先验证资格与资料存在）」未规定资料状态，实现按「存在即可重放」读法（documents.ts:462-466）；与 SLC-001 重放语义一致、无泄密、已清除时同键 404。记录该读法供后续切片/契约演进核对，改读法先改规约。 |
| IR3T-01 | low | 否 | open | **「completeUpload 重放遇已删除/已清除资料 404」无用例**（CHG-006 IR6-05 澄清、实现已就位：replaySaved 检查 status==='active' 否则 404，documents.ts:68-77）。slc002 只在资料 active 时重放。建议补一条：保存→删除→同字节再 PUT→404，防后续重构回退该行为。 |
| IR3T-02 | info | 否 | open | **SLC-002 幂等冲突/并发与 v1/v2 游标互斥无直接用例**：IDEMPOTENCY_CONFLICT（同键异载荷）与 IDEMPOTENCY_IN_PROGRESS（并发同键）仅由 slc001 AC-008/AC-011 经共享 claimIdempotency 覆盖（createUploadSession/restoreDocument 未在本切片直接演练）；v1 游标用于 listDocuments / v2 用于 listPatients 的互斥只有代码判别、无用例。属覆盖面说明：共享机制已有 SLC-001 证据，非缺陷。 |
| IR3T-03 | info | 否 | open | **AC-117 用例注释与断言不符**：slc002.test.mjs:610 注释称「甲用乙的幂等键重放恢复」，实际代码生成的是新键 `key()`（乙的键未捕获）。断言的属性（异账号新键对在档资料恢复 404）成立且异账号同键场景已在 AC-118 用真实同键覆盖，仅注释误导，建议改注释。 |

## 4. Limitations

- 未验证真实 OCR/识别供应商接入（TASK-004）、对象存储适配器（DEC-003 部署阶段）、真实登录（DEC-005 未决）与真机/模拟器行为——契约与证据均未声称这些已完成，AC 状态保持 specified。
- `confirmObservations`（1–200 整批原子）、`dismissObservation` 已驳回 409、重复候选/关联（TASK-004 操作 11–17）的契约语义本轮只核对了「未越界实现」，其运行正确性留待 TASK-004 审查。
- 并发（cancel vs complete、并发同键）以 `for update` 锁路径读码 + 既有 SLC-001 AC-011 为准；未在本轮构造真并发竞态用例（1 CPU 环境下不可靠）。
- 畸形 URL 探针（IR3-01）使用内存桩（不连库），路由层行为与真实服务一致（错误发生在路由解析，先于任何 handler）。
- 门禁当前 `FAIL: TASK-001 缺当前代码证据` 为等待本轮（第八轮增量报告）的中间态；本报告不据此判 blocked。收口后应全绿，否则下一轮以门禁输出为准重新评估。

## 5. 结论

TASK-003（SLC-002 操作 1–10）实现与契约逐操作核对一致，处理顺序、幂等/重放/墓碑、流式校验与失败语义、回收站与清除、v2 游标、跨家庭隔离与家庭共同可见全部成立；集成测试期望来自验收场景并断言副作用，变异验证证明关键语义会被测试捕获；证据真实、可复现、绑定当前摘要。无阻断项。IR3-01（畸形 URL）为既有且不泄密，建议随下一批代码改动一并修复。
