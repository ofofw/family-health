# TASK-004 第一轮实现独立审查（SLC-002 服务端识别核对与重复关联，操作 11–17）

- 审查轮次：第一轮（独立审查员：claude-sonnet-5-5 via T3 Code，只读审查；只新建本报告与 evidence/task-004-review.log）
- 所审提交：实现 `d7a2111`（TASK-004 实现，父 `4573c46`）；证据 `52be7f4`；仓库 HEAD = `52be7f4`，受跟踪文件无改动
- 三项摘要（本机复算，与提示词一致）：
  - SPEC `6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7`
  - TASKDEF `762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd`
  - TASK-004 范围 CODE `50357b6a122948161f6efb7c04303d397c4e72e072f4d6ca057d9380169fd9fb`（TASK-001/003 同值复算一致）
- 生成物：`git diff 4573c46 d7a2111 -- services/api/src/http/contract.generated.json` 为空（逐字节未变）；内部 `sourceSha256 = 4053883bcf0c2d0d23384fb4276f9aea2ab745657d06c42cc250ad29b9695fa5`（= sha256(openapi.json)）；副本构建后重新生成逐字节一致（sha256 `a02bda5f…`，与入库文件相同），git status 干净
- 命令与输出汇总：见 `evidence/task-004-review.log`（UTF-8 校验通过，无多字节残片）

## A. 范围核对 —— 通过

- `git diff 4573c46 d7a2111 --stat`：16 个文件全部位于 allowed_paths（`services/api/` 13 个、`tests/integration/` 3 个），无越界文件
- 三项摘要复算与提示词一致（见上）；TASK-001/003 code-digest 复算同值 `50357b6a…`
- 生成物逐字节未变、sourceSha256 一致（本任务无契约改动，与 tasks.json note 一致）
- 证据提交 `52be7f4` 相对 `d7a2111` 只含 `evidence/`、`evidence/README.md`、`specs/tasks.json`（TASK-004 挂两层证据 + TASK-001/003 同次运行重绑），不触碰代码

## B. 规约符合性（逐操作读码）—— 通过

对照 `specs/contracts/openapi.json`（操作 11–17 请求/响应/错误码/描述）、`specs/slices/002-intake-recognition-review.md`、`specs/requirements.json`（INV-004/005/007/008/009）、`specs/acceptance.json`（AC-102/103/105/109/110/111/112/115/116/121 原文）、`specs/decisions.json` DEC-012、`changes/007`。逐处理器核对 `http/review.ts`（七处理器）与 `http/app.ts`、`http/validate.ts`、`http/shared.ts`、`db/recognition.ts`、`db/observations.ts`、`db/documents.ts`、`db/migrations.ts`（v3）、`recognition/{port,standin,executor}.ts`：

1. **处理顺序**：鉴权 401 在 `onRequest` 钩子（解析请求体之前）✓；JSON 语法 400（catch-all parser 抛 FST_ERR_CTP → 统一 BAD_REQUEST）✓；家庭资格 404（`requireMembership` 先于幂等与对象校验，重放前重新验证资格，符合 x-idempotency.authorizationBeforeReplay 与 AC-006 先例）✓；对象可见性 404（`lockActiveDocument` 回收站按 404；他家庭/不存在统一 404）✓；字段/查询 422（幂等键头、body schema、部分日期日历真实性、查询单值）✓；幂等占用/重放 409 或 201/200 ✓；版本/状态冲突 409（可见性 404 先于状态冲突——测试钉住）✓；写入最后 ✓。新键 + 不可见对象时幂等占用行随事务回滚，可观察行为与注释顺序一致（注释与代码位序的细节差异见 IR4-03）。
2. **requestRecognition**：空体受理——无请求体与 `{}` 同一指纹（`fingerprint({documentId})`，同一把键指向另一份资料按异 payload 409），其余内容 422（`[1]`→body invalid、`{extra}`→unknown_field，均被测试钉住）✓；同资料同版本 queued/processing → 409 STATE_CONFLICT（`hasActiveTaskForVersion` 只查这两种状态，complete/partial/failed 可再发起）✓；任务在响应事务提交后才 `executor.schedule`，响应不等待识别 ✓；完成时只往仍 pending 的字段写候选（case when 四字段，confirmed/dismissed 一字不动）✓；先删早期任务的 pending 观察值再插新候选（人工补录/confirmed/dismissed 不动）✓；不改资料 version、只更新 recognitionStatus ✓；资料已删除/清除 → 任务 failed(document_deleted) 且不写任何候选（AC-121，含恢复后不出现晚到候选）✓。
3. **confirmObservations**：items 1–200 由契约 schema 驱动 ✓；整批单事务原子 ✓；任一项不属于本资料 → 整批 404 ✓；任一项版本不符 → 整批 409 VERSION_CONFLICT、conflict 指出第一项不符者、不写入任何项 ✓；任一项已 dismissed → 整批 409 STATE_CONFLICT（版本检查先于状态检查，与「版本/状态冲突」位序一致）✓；成功每项 status=confirmed、version+1、记录 confirmedBy/At，人工更正以人工值为准、confidence 保持原值 ✓；批内重复 observationId → 422 ✓。
4. **createObservation**：201、创建即 confirmed（confirmedBy=当前账号、confidence=null、version=1）、不影响资料 version ✓。
5. **dismissObservation**：`{expectedVersion}` 必填（契约 required + 校验）✓；status→dismissed、version+1、confirmed 记录清空 ✓；已 confirmed 的也可驳回（测试钉住）✓；已 dismissed 再驳回 409 STATE_CONFLICT ✓；驳回后不出现在任何结果集（`listObservations` status<>'dismissed'）✓；加锁顺序资料行→观察值行，与批量确认一致 ✓。
6. **重复关联（INV-009）**：候选只来自同家庭、active、未折叠（`duplicate_of_document_id is null`）、未参与关联（`not exists duplicate_links` 两侧）✓；reason identical_sha256（score=1）/ similar_content（确定性内容指纹，score=0.8，≤100 条）✓；未确认前不合并任何值、不折叠、不改变计数（AC-116）✓；confirmDuplicate 两份都必须可见且在档、锁按 id 排序、同一份 422、任一侧已参与关联 409 STATE_CONFLICT、版本不符 409（先主后重复）、成功后折叠 + 两份 version 均 +1 ✓；DB 层双侧唯一约束（`duplicate_document_id` 主键 + `primary_document_id` 唯一索引）兜底 ✓；removeDuplicate 用查询参数 expectedVersion、关联不存在或已撤销 404、撤销后原样恢复 + 两份 version 均 +1 ✓；deleteDocument 同时解除关联并给对方 version+1（INV-007；无测试钉住，见 IR4T-01）✓。
7. **幂等**：scope=[accountId, operation, familyId, key]（= accountId + operationId + targetFamilyId）✓；同 payload 重放原状态码与原对象 ID ✓；异 payload 409 IDEMPOTENCY_CONFLICT（先通过字段校验再比较指纹，测试钉住）✓；并发同键 lock_timeout 3s → 409 IDEMPOTENCY_IN_PROGRESS + Retry-After ✓；重放在记录被清除（级联删除/墓碑）后 404、不重建（x-idempotency.deletion）✓；回收站资料的回放行为见 IR4-02。

## C. 执行器与并发 —— 通过

- 每资料串行链（`RecognitionExecutor.chains` 按.documentId 链式 `prior.then(execute)`，不同资料并行）；后发起任务在旧任务完成前不开始（测试钉住，MUT-6 证承重）✓
- 进程重启 requeue：`onReady → recover()` 把遗留 queued/processing 重新入队（文档已删除的任务重跑后经 completeTask 按 document_deleted 丢弃；已清除的任务随级联删除消失）✓；`onClose → drain(5s)` 有上限等待，进程退出后未完成任务留在 processing、下次启动接管——不丢任务、不悬挂 ✓
- 同资料同版本进行中任务唯一索引兜底：`recognition_tasks_active` partial unique index（处理器判定在资料行锁内串行化，索引兜底并发；测试直接插行验证索引生效）✓
- 端口输出不合规（值类型/长度/枚举/置信度/页码）→ 任务 failed(recognition_unavailable)、资料状态同步、不写一行候选（测试钉住）✓
- 事务边界：认领、读输入、完成各为独立短事务；识别端口调用在事务外 ✓
- 加锁顺序：confirmDuplicate 按 id 排序锁两份资料（A←B / B←A 不互相等待）；驳回与批量确认都是资料行 → 观察值行；完成事务是任务行 → 资料行 → 观察值行，与处理器方向一致，未发现死锁环 ✓
- 多实例限制：executor.ts 注释如实标注「单进程执行器假设；多实例部署需改为外部队列」✓；README 未提及（并入 IR4-01）

## D. 测试质量 —— 通过

`tests/integration/slc002-review.test.mjs` 14 项 = 10 条 AC 逐条 + 4 个支撑用例（requestRecognition 串行/重放/空体、识别失败映射、进程重启恢复、操作 11–17 处理顺序）；`harness.mjs` 改动仅 8 行（recognition/duplicateDetector 注入，恒等扩展）。

- 断言钉住规约而非同义反复：具体值与结构断言（conflict 四元组逐字段 deepEqual、替身输出对同一 sha256 的确定性比对、needsReview 进/出核对队列、dismissed 行原样保留而 pending 行删除、version 精确断言、「可见性 404 先于状态冲突」顺序断言、IDEMPOTENCY_CONFLICT 与 STATE_CONFLICT 区分）✓
- 闸门端口真的控制完成时机：`gatedPort` 用未 resolve 的 promise 挂住端口，`until` 只等任务开始；AC-103/AC-121/串行断言依赖闸门时序，finally 中 `gp.auto` 放行避免悬挂 ✓
- 顺序依赖：各用例独立 seedFamily + 唯一 tag 生成 PDF（sha256 互不相同），共享夹具 `h` 只提供进程与数据库实例；全套 `--test-concurrency=1` 串行，本次独立复跑与绑定运行均 39/39 通过 ✓
- 每个响应经契约校验：harness `makeClient` 对状态码、JSON schema、必备响应头、Retry-After 条件、requestId=X-Request-Id 全量断言 ✓

## E. 证据核对 —— 通过

- `evidence/task-004-contract.json` 与 `task-004-integration.json`：id/layer/task/spec_digest/code_digest/cases/command/exit_code/output_path/timestamp/environment/note 齐全；spec/code 摘要与复算一致；`exit_code=0`；timestamp 带时区（2026-12-04T20:40:16+08:00）；output_path 存在
- 日志与 note 一致：契约日志 4 项 ✔ + tests 4/pass 4/fail 0；集成日志 tests 39/pass 39/fail 0，39 个用例标题与三个测试文件逐条对应（slc001 14 + slc002 11 + slc002-review 14）；cases 十条 AC 与 note 逐条一致
- environment 文案如实：`/tmp/fh-clean` @ d7a2111 存在且工作区干净（本轮只读核验）；「构建后生成物逐字节未变」在本轮副本构建中得到独立复现；「无真实认证供应商、无真机」与 DEC-005/DEC-011 一致
- TASK-001/003 重绑证据：六份 JSON 同一 timestamp、同 code_digest，重绑段如实写明「与 TASK-004 同一次运行：契约 4/4、集成 39/39；操作 1–10 行为断言未变」；「25/25」指其两文件子集，语义自洽

## F. 独立复跑 —— 一致

按硬边界步骤：`git clone → /tmp/fh-rev-t4 @ d7a2111`、`tests/integration` 与 `services/api` 各 `npm ci`、`npm run build && npm run test:contract && npm run test:integration`。结果：契约 4/4、集成 39/39、`INTEGRATION_EXIT=0`（72.7s）；39 个用例标题（去掉耗时后）与 `evidence/task-004-integration.log` 逐条 diff 为空。副本 git status 全程干净、生成物逐字节未变。

## G. 变异验证（6 组，每组带控制组；全部在 /tmp/fh-rev-t4 副本内做，已删除）

| 组 | 改动位置 | 预期 | 实际 |
|---|---|---|---|
| MUT-1 | `db/recognition.ts` completeTask：四字段 `case when …='pending'` 改为无条件写入（覆盖人工值） | AC-110 红 | ✔ 红：AC-110、AC-103 两项 fail（2/14）；控制组还原后 14/14 绿 |
| MUT-2 | `db/recognition.ts` completeTask：`if (!d \|\| d.status !== 'active')` 改为 `if (!d)`（去掉删除/清除丢弃判断） | AC-121 红 | ✔ 红：AC-121 fail（1/14）；控制组 14/14 绿 |
| MUT-3 | `http/review.ts` confirmObservations：删除版本比较循环 | AC-112 红 | ✔ 红：AC-112 fail（1/14）；控制组 14/14 绿 |
| MUT-4 | `http/app.ts`：删除 `app.removeAllContentTypeParsers()` 行 | 「带 Content-Type 的空体」红 | ✔ 红：requestRecognition 用例 fail，断言输出显示空体（application/json + 空串）→ 400 BAD_REQUEST（内置 parser 拒绝）；控制组 14/14 绿 |
| MUT-5 | `db/documents.ts`：`FOLDED_SQL` 改为 `false`（列表不再折叠重复资料；该常量仅用于 listDocumentsPage） | AC-115 红 | ✔ 红：AC-115 fail，AC-116 的列表计数断言连带 fail（3/14）；控制组 14/14 绿 |
| MUT-6 | `recognition/executor.ts` schedule：去掉 `prior.then(...)` 链（同资料并发） | 串行断言红 | ✔ 红：requestRecognition 用例 fail 于「旧任务未完成前新任务不开始」（actual=2）；控制组 14/14 绿 |

六组全部「变异变红 + 还原复绿」，证明对应测试钉住对应规约点。

## H. 安全/隐私 —— 通过

- 错误响应：`Error.message` 取自 MESSAGES 常量表（稳定通用文案）；VERSION_CONFLICT 对观察值单独一句（文案指明资源类型，仍为通用文案）；语法错误 400 不回显请求体（测试钉住 `!message.includes('"x"')`）；未预期错误统一 503 不输出细节
- 不回显请求体/路径：违规项只含字段路径与原因枚举（`toViolations` 注释与实现一致，不暴露值）；`single()`/校验器不拼接用户输入
- 幂等键/请求内容不落日志：代码无请求体或键的日志输出；执行器日志只含 taskId、字段路径违规列表（`bad.slice(0,20)`，不含值）
- standin 无真实患者信息：替身输出由 sha256 派生的合成医院/指标名，不读取字节、不含任何真实数据 ✓

## Findings

| id | severity | blocking | status | title | disposition | review_rounds |
|---|---|---|---|---|---|---|
| IR4-01 | low | 否 | open | `services/api/README.md` 未随实现提交更新：`npm test` 描述仍是「slc001 + slc002，串行」（package.json 已加 slc002-review），模块清单未列 `http/review.ts`、`db/observations.ts`、`db/recognition.ts`、`recognition/*` 与迁移 v3，集成测试段落未提 slc002-review.test.mjs；执行器单进程假设只在代码注释标注，README 无对应说明 | 非阻断：文件在 allowed_paths 内、纯文档不影响摘要；建议下次触碰 services/api/ 时同步 | [1] |
| IR4-02 | info | 否 | open | 操作 11–14 的幂等重放在「回收站（已删除未清除）」资料上回放原响应，仅在记录被清除（级联删除/墓碑）后 404。规约对 completeUpload 明确「已删除或已清除→404」、对 restoreDocument 明确「记录未被清除即可」，对操作 11–17 未定；实现选 restoreDocument 同款读法并写入注释（review.ts「已清除 → 404」），审查提示词 B.7「重放遇已删除/清除对象 404」按字面更严。无 AC 钉住、无泄露面（回放的是该账号自己的原响应） | 非阻断：规约歧义，留作下批规约改动时的澄清候选（比照 CHG-007 对 restoreDocument 的处理），届时若改读法需补测试 | [1] |
| IR4-03 | info | 否 | open | `review.ts` 头注释声称「对象可见性 404 → 幂等占用/重放」，代码里 `claimIdempotency` 在 `lockActiveDocument` 之前（新键 + 404 时占用行随事务回滚，可观察行为一致；唯一可观察差异是并发 in-progress 409 与 404 的极窄竞态，规约未定） | 非阻断：行为与规约一致；下次触碰时对齐注释即可 | [1] |
| IR4T-01 | low | 否 | open | 「deleteDocument 解除已确认重复关联并给对方 version+1」（INV-007；`http/documents.ts:426-433`，本任务新增）无任何集成用例钉住（slc002/slc002-review 均无删除已关联资料的用例） | 非阻断：DB 约束与代码就位；建议下次触碰 tests/integration 时补一条（删除主资料或重复资料后关联行消失、对方 version+1、恢复独立） | [1] |

无阻断项：证据真实可复现（契约 4/4、集成 39/39 独立复跑一致）、未发现假 PASS、未发现规约内部硬矛盾、未发现硬规则违反（审查全程只读仓库，仅新建本报告与日志两文件；实验在 /tmp 副本完成并已清理）。

## 结论

**verdict: ready**（TASK-004 实现提交 d7a2111 与两层证据 52be7f4 通过第一轮独立审查；IR4-01/02/03、IR4T-01 四条非阻断，处置建议见上；independent_review 层由主代理按 evidence/README 规则挂接本报告后转 done）
