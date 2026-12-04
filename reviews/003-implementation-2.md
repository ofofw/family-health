# TASK-003 实现独立审查 · 第二轮（增量：IR3-01/IR3T-01/IR3T-03 修复 + CHG-007 规约澄清后的重绑复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理；未读实现者对话，按增量范围只读审查） |
| 日期 | 2026-12-04 |
| HEAD | 74df781（74df781b01fe57460490e31b0a62b2b15fb9c3fb）；被审实现提交 41dcd39；规约批次 bf63966；证据重绑 69f4722；上轮基线 aca7ca3（实现提交 2e0d704） |
| SPEC_SHA256 | 6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7 |
| TASK_DEFINITIONS_SHA256 | 762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd（未变） |
| TASK-003 CODE | fc390c6aca7075bca4cae31ef6fbb0011013d69d64fe88e14342f00fe0914286（与 TASK-001 同范围同值；上轮 825b7906…） |
| 审查范围 | 增量 `aca7ca3..41dcd39` 的实现相关文件（bf63966 规约批次 + 41dcd39 实现）+ HEAD 处重绑证据（69f4722）+ 74df781 性质确认；全量回归与变异验证在副本独立复现 |
| 结论 | **VERDICT: TASK-003 = ready**（0 阻断；上轮 3 项 resolved + 2 项 info 备查维持；本轮新增 3 info，见 §5） |

命令与输出全文见 [evidence/task-003-review-2.log](../evidence/task-003-review-2.log)（与 TASK-001 第九轮共用，`## 第 n 步` 分节）。

## 1. 上轮 findings 逐条状态

| ID | 上轮 severity | 本轮状态 | 依据 |
|---|---|---|---|
| IR3-01（畸形 URL 绕过统一错误处理，medium） | medium | **resolved** | 41dcd39 以 Fastify 构造选项 `frameworkErrors` 接管路由层错误（app.ts:48-61、69）：先 `authenticate()`（app.ts:36-42，写 `Cache-Control: no-store`、`X-Request-Id`，bearer 鉴权失败 → 401 UNAUTHENTICATED + WWW-Authenticate），通过 → 400 BAD_REQUEST 固定文案；非 ApiError → 503。AC-010 末尾新增三条断言（slc001.test.mjs:344-360）钉住。变异：删 `frameworkErrors:` 一行 → AC-010 红（MUT-1，回退 Fastify 原生 400 非契约体，断言消息实证）；自选变异：401 分支降级 400 → AC-010 红（MUT-3）。 |
| IR3-02（verifying 会话状态不可达，low） | low | **resolved**（以规约澄清处理，无代码改动） | bf63966 在 `specs/domain.md`、`specs/slices/002-…md`、`openapi.json` 的 `UploadSession.status` 描述（生成物同步 4 处）注明「verifying 为保留态：校验在 completeUpload 同一请求内完成，轮询不保证观察到，客户端不得依赖」。实现（从不写 verifying）与澄清后文本一致，枚举与序列未变，无新矛盾。 |
| IR3-03（竞态路径孤儿存储对象，info 备查） | info | **open（备查，维持）** | 本轮无相关改动；maintenance/purge.ts 的 GC 巡检预留注释仍在。启用巡检前保持同步的建议继续有效。 |
| IR3-04（restoreDocument 重放读法，info） | info | **resolved**（以规约澄清处理） | bf63966 把契约 restoreDocument 描述补为「资料存在指记录未被清除，与其当前在档/回收站状态无关，重放不因之后的删除或再次恢复而改判」；切片「删除与回收站」补一句同义。读码核对 documents.ts:463-468：replay 分支仅要求 `getVisibleDocument` 非 null（记录未被清除、资格有效），不查当前 status，已清除走墓碑/行已删 → 404 —— 与澄清后契约及 `x-idempotency.deletion` 逐字一致，实现零改动即合规。 |
| IR3T-01（删除/清除后重放 404 无用例，low） | low | **resolved** | slc002 AC-108 Content-Type 用例末尾新增（slc002.test.mjs:331-345）：软删除（带 expectedVersion）→ 同字节重放 404 且无 `upload-replayed` 头；置 `purge_at` 过期并 `purgeDueDocuments` → 再重放 404；`objects(h)` 等于重放前快照、`countTemp(h)` 前后快照相等。变异：仅删 documents.ts:72 的 `|| d.status !== 'active'` → AC-108 红（MUT-2，已删资料重放回 200+replayed=true，断言消息实证）；`!d` 半支由「清除后重放 404」断言钉住。 |
| IR3T-02（SLC-002 幂等冲突/并发与 v1/v2 游标互斥无直接用例，info 备查） | info | **open（备查，维持）** | 本轮未新增该面用例；共享机制仍由 slc001 AC-008/AC-011 覆盖，代码判别未变。 |
| IR3T-03（AC-117 注释与断言不符，info） | info | **resolved** | 注释改为「甲再发起恢复（幂等作用域含账号：乙的键对甲不是重放，这里用新键等价）→ 资料已在档 → 404，且不影响资料」，与代码（新键 `key()`、在档资料 404）相符；断言未动。 |

## 2. 增量逐文件核对

- **范围**：`git diff aca7ca3..41dcd39` 含上一轮收口提交 2ee9c22（第一轮审查记录、review-8 证据、evidence/README、设备手册 VM-0-3 去状态化——均为上轮簿记）；实现相关仅 bf63966（7 文件）+ 41dcd39（3 文件）。越界检查：`apps/android`、`tools/check_specs.py` 本体、`services/api/scripts/`、`specs/{requirements,decisions,acceptance,slices}.json` 零改动（日志第 7 步）。69f4722/74df781 只动 evidence/、reviews/、tasks.json、services/api/README（重绑与收口，不在实现范围）。
- **bf63966（规约批次）**：夹具修正（test_check_specs.py：后续任务不论状态一律退回 planned，检查器本体未改）；三处去状态化措辞（openapi `info.description`、根 `x-status`、contracts/README、切片首段 specified→ready 与 specs/slices.json 一致）；两处读法澄清（verifying 保留态、restoreDocument 重放「资料存在=记录未被清除」）；`info.version` 0.2.0→0.2.1；changes/007 记录齐备。
- **生成物**：`npm run build` 于 /tmp/fh-clean @ 41dcd39 后 `git diff --exit-code src/http/contract.generated.json` exit 0（逐字节可复现）；`aca7ca3..41dcd39` 的生成物 diff 仅 `sourceSha256`（= sha256(openapi.json) 实算 4053883bcf0c…）与 4 处 `UploadSession.status` description——纯描述变化，路径/操作/schema 形状未变（日志第 2、7 步）。
- **41dcd39（实现）**：app.ts +43/-8（`authenticate()` 抽取 + `onFrameworkError` + 构造选项）；onRequest 钩子改为调用同一 `authenticate`（对常规路由是恒等重构）；slc001.test.mjs +17（纯新增断言，无删改）；slc002.test.mjs +17/-1（AC-108 末尾新增 + 一行注释改写）。现有用例期望无一削弱。

## 3. 语义核对（处理顺序与安全语义）

1. **401 先于 400**：框架错误发生在任何钩子之前，`onFrameworkError` 先鉴权后归 400，与 README「鉴权 401 → 路由层/JSON 语法 400 → …」及新增的 frameworkErrors 一句一致。实证：AC-010 新增循环第一案例（无鉴权畸形 URL）断言 401 + www-authenticate；MUT-3（把 401 分支硬改 400）→ AC-010 红。
2. **400 契约体与必备头**：三个案例均断言 body 键恰为 `['code','message','requestId']`、`code` 正确、`validateResponse('createFamily', status, body) === null`（401/400 都过 Error schema）、`cache-control: no-store`、有 `x-request-id`；必备头由 `authenticate()` 在抛错前写入，代码核实（app.ts:37）。
3. **不回显、不泄露**：`assert.ok(!res.body.includes(secretPath))` 对三案例生效（secretPath 为随机 UUID 前缀、分别嵌入畸形段与 60000 字符超长段）；400/401 文案均取固定 MESSAGES 表。超长路径案例实测 60000 字符 → 400（FST_ERR_PARAM_TOO_LONG 走同一 handler）。
4. **503 分支可达性**：`authenticate` 内非 ApiError 异常（真实适配器 verify 抛错，如依赖故障）→ 503 SERVICE_UNAVAILABLE，与 setErrorHandler 的依赖故障语义一致；夹具 verify 不抛错故集成层不可达，属防御性分支，合理。
5. **日志**：框架错误经 `req.log.warn({ err, requestId })` 入服务端日志（生产 `logger: true`，pino 结构化）；`FST_ERR_BAD_URL` 的 message 含攻击者路径文本 → 仅入日志不进响应，与访问日志同类暴露，pino JSON 转义控制字符，可接受 → 记 IR3-05（info）。
6. **两处重放读法并存无矛盾**：completeUpload 重放要求资料 active（契约明文「重放时若对应资料已删除或已清除，按 404 处理」）；restoreDocument 重放只要求记录未被清除（本轮澄清明文）。二者是契约分别规定的不同操作语义，实现分别一致。

## 4. 测试审查与变异验证

- **钉住能力**：三组变异（副本 /tmp/fh-rev-mut @ 41dcd39，已完成并删除；控制组先复绿再变异，日志第 5 步）：
  - MUT-1（修复声明复现）：删 app.ts `frameworkErrors: …` 一行 → AC-010 **fail 1**（expected 401, 实得 Fastify 原生 400、回显路径、非契约体）；
  - MUT-2（修复声明复现，按行号仅改 documents.ts:72）→ AC-108 Content-Type **fail 1**（已删资料重放 200 + replayed=true，expected 404）；还原后对照 pass 1。注：首次 sed 同文本误中 3 处（72/367/380），已还原后按行号重做并如实记录；
  - MUT-3（自选）：onFrameworkError 401 分支改为直接 `reply.status(400).send(BAD_REQUEST)` → AC-010 **fail 1**（expected 401, actual 400）。三组均红，控制组均绿。
- **harness 绕过**：新增断言直接 `h.app.inject`，绕过 harness 的操作匹配与逐响应校验，但显式补了键集合、code、`validateResponse`（契约 Error schema）、两个必备头与 401 的 www-authenticate——契约校验未缺失。遗漏的两项（requestId↔X-Request-Id 相等、X-Request-Id 长度上界）由实现结构性保证（均取 `req.id`），记 IR3T-04（info）备查。
- **countTemp 前后快照**：可靠——storageRoot 下含 `tmp` 的目录项本身计入（含存储临时目录与其内临时文件），绝对值断言会脆；用例以 `tmpBefore` 快照与用例开头对齐、末尾再比对，且与 `objects(h)` 快照互证，写法成立。
- **无同义反复**：三案例的期望值（401/400/400）来自处理顺序规约而非实现回读；IR3T-01 断言副作用（对象集合、临时字节、响应头缺省）而非只看状态码。

## 5. Findings

| ID | severity | blocking | status | title | detail | recommendation |
|---|---|---|---|---|---|---|
| IR3-05 | info | 否 | open | 框架错误日志包含攻击者可控路径文本 | `onFrameworkError` 的 `req.log.warn({ err })` 会把 FST_ERR_BAD_URL/FST_ERR_PARAM_TOO_LONG 的 message（含原始请求路径）写入服务端日志；仅入日志不进响应（有断言），pino 结构化转义，暴露面与访问日志同类。 | 可接受。启用日志采集/告警时把日志存储视为不可信输入汇；如需进一步卫生，可在该分支截断/摘要化 err.message。 |
| IR3-06 | info | 否 | open | 重绑证据 environment 字段有替换残留 | 四份重绑 JSON（task-001/003 × contract/integration）的 environment 写成「干净检出 git clone → /tmp/fh-clean 干净检出 git clone → /tmp/fh-clean @ 41dcd39」——同一事实重复两遍（上轮字符串替换残留）；两半均属实（日志内证 pg 路径、本审查员独立复现），非冒充。 | 下次触碰这些证据文件时顺手清理为单句；不要求本轮返工。 |
| IR3T-04 | info | 否 | open | AC-010 直连注入块未覆盖两项 harness 附加检查 | 直接 `h.app.inject` 绕过 harness，故未断言 body.requestId 与 X-Request-Id 头相等、未校验该头的 maxLength 200；两者均由实现取同一 `req.id` 结构性保证，现状无风险。 | 若后续把该场景搬进 harness 可调用的助手，顺带补两项断言；不阻断。 |

## 6. 回归与证据核对

- **回归**（/tmp/fh-clean @ 41dcd39，独立复跑）：`npm run build && npm test` exit 0；契约 4/4 + 集成 25/25（slc001 14 + slc002 11）；29 个用例标题与重绑证据日志逐条一致（日志第 3、4 步）。
- **证据真伪**：四份 JSON 十一字段齐全，spec_digest=6f0bffd4…/code_digest=fc390c6a… 与实算一致；`timestamp`=日志 mtime（2026-12-04T16:57:39+08:00）；exit_code=0；output_path 指向仓库内实际文件；task-001 与 task-003 同层日志 md5 相同（同一次干净检出运行的诚实合并重绑）；日志内证（pg 从 /tmp/fh-clean/tests/integration/node_modules 启动、build 行 source 4053883bcf0c…）与 environment 声明一致；本机 nproc=1、Node v24.22.3 与声明相符；时间线连贯（运行 16:38 CST → 入仓 16:57:39 → 提交 16:59:33）。cases 与 tasks.json 逐一相符（TASK-003 integration = AC-101/107/108/113/114/117/118）。
- **门禁中间态**：`check_specs.py` 9 条 FAIL 全部源于三个「审查层」证据（task-001-review-8.json、task-003-review.json、task-002-review-6.json）仍绑旧摘要 f0a03e04…——即等待本报告与后续收口的诚实中间态；contract/integration 层全部新鲜。unittest 35/36，唯一失败 `test_baseline`（夹具断言全绿）同因。本报告出具并挂 review-2 后，TASK-001/TASK-003 的 FAIL 应清零；TASK-002 属第七轮待办，不在本轮范围。

## 7. Limitations

- 增量复核：只深审 aca7ca3→41dcd39 的 diff 与 HEAD 证据；SLC-002 全量语义的第一轮审查（reviews/003-implementation.md）仍为基线，本轮未重读全部 479 行 documents.ts。
- 503 分支、认证适配器异常路径为读码结论（夹具不抛错，集成层不可达）；并发竞态仍以锁路径读码 + AC-011 为准（1 CPU 不构造真并发）。
- 任务/切片/证据层的收口动作（挂 review-2 JSON、tasks.json 更新）由主代理执行，届时以门禁输出为准。

## 8. 结论

IR3-01/IR3T-01/IR3T-03 修复属实且被测试钉住（三组变异复现变红），IR3-02/IR3-04 的规约澄清与实现一致、无新矛盾；生成物可复现、增量无越界、重绑证据真实且绑定当前摘要、全量回归 4/4 + 25/25 独立复得。**VERDICT: TASK-003 = ready**（0 阻断；新增 3 info 非阻断）。
