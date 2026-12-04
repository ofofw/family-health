# TASK-003 实现独立审查 · 第三轮（增量：TASK-004 实现 d7a2111 + 修复 b9d57e4 对共同范围的影响复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-04 |
| HEAD | 852056a（852056afdccade1b289bf4b3b8e2a154d5774bab）；受跟踪文件无改动；TASK-003 本轮增量 = `git diff d20c0db b9d57e4 -- services/api tests/integration`（d20c0db 为 CHG-007 收口，即上轮所审基线的最终态） |
| SPEC_SHA256 | 6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7（未变） |
| TASK_DEFINITIONS_SHA256 | 762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd（未变） |
| TASK-003 CODE | 1b8ab15ce5e363459aecf99c859d1761e70a03d0bb9144616c7b2702c0847576（与 TASK-001/004 同 allowed_paths 同值，实算复核一致；上轮 fc390c6a…） |
| 本轮问题 | TASK-004 的实现与第一轮审查修复落在与 TASK-003 相同的 allowed_paths（services/api/ + tests/integration/），TASK-003 的 contract/integration 证据随之重绑；本轮判定：操作 1–10 行为是否未变、重绑证据是否真实、25 个既有用例是否未被削弱。 |
| 命令与输出 | 全文见 [evidence/task-004-review-2.log](../evidence/task-004-review-2.log)（三份报告共用） |
| 结论 | **verdict: ready**（0 阻断；JSON 内 10 条累计 findings 状态全部维持或已核，无恶化；本轮新增 1 条 info IR3-07） |

## A. 范围与摘要 —— 通过

- TASK-003 增量（`d20c0db..b9d57e4` 限定 services/api + tests/integration）16 个代码文件全部在 allowed_paths 内；`git diff b9d57e4 852056a --stat` 只含 evidence/、reviews/004-implementation.md、specs/tasks.json（TASK-004 note 一行），不触碰 TASK-003 定义字段（TASKDEF 未变）。
- 生成物 `git diff d20c0db b9d57e4 -- services/api/src/http/contract.generated.json` 为空——TASK-004 全程无契约改动，TASK-003 的契约面（操作 1–10）自上轮起逐字节未变。
- 三项摘要复算一致：SPEC/TASKDEF 未变；TASK-003 CODE = 1b8ab15c…（与 TASK-001/004 同值）。

## C. 操作 1–10 行为是否未变 —— 逐文件核实 + 双版本探针实证

### C.1 `http/app.ts`（+30/-8）

- `removeAllContentTypeParsers()` + `'*'` 解析器空体→undefined：对操作 1–10 的可观察行为用双版本探针实证（/tmp/fh-rev-r2 副本分别在 b9d57e4 与 d20c0db 构建，同一 16 种请求形状直发 createFamily/deleteDocument）：**13 种形状逐字节一致**（有效 JSON × application/json、charset=utf-8、无 Content-Type → 201；空体 POST ×有/无 Content-Type → 400 BAD_REQUEST「请求格式无效。」不回显；纯空白体 → 400；非法 JSON → 400 不回显；DELETE 无 Content-Type → 404；必备头 Cache-Control: no-store 与 X-Request-Id 全部在位）。**3 种差异**（全部为契约外输入、全部源于解析器统一的有意改动，记 IR3-07）：text/plain + 有效 JSON 体从「body 字符串 → 422 body invalid」变为按 JSON 解析；DELETE + application/json + 空体从 400 变为按无请求体继续（404）。
- 400 不回显（语法错误走 FST_ERR_CTP 分支 → BAD_REQUEST 固定文案）、413 兜底（bodyLimit 64KB + FST_ERR_CTP_BODY_TOO_LARGE → 413 + connection: close，代码未动）、流式 completeUpload 不受影响（removeAll 在注册路由之前执行，documents 插件的流式 parser 在其后注册；AC-101/107/108 含 Content-Type 不符用例在复跑中全过）——均与改动前一致。
- `AppDeps` 新增可选 recognition/duplicateDetector（缺省 DeterministicStandIn）与 onReady(recover)/onClose(drain)：无识别任务时 `requeueStuckTasks` 返回空数组 → 不调度（executor.ts:85-89）；drain 的 inflight 为空 → 立即解决（:92-94），为空操作——25 个既有用例（每个 close 都过 drain）全绿佐证。
- 错误处理与必备响应头未变：authenticate()、setErrorHandler 结构、frameworkErrors（IR3-01 修复体）均未动；errorBody 新增的观察值专属文案只在 `conflict.resource === 'observation'` 时生效，操作 1–10 的版本冲突 resource='document'（shared.ts:21）→ 文案不变。

### C.2 `db/documents.ts`

- `NEEDS_REVIEW_SQL` 只加 `or exists (... observations pending)`——只收窄方向为「只加宽」的 OR 项，observations 空表时恒 false，核对队列结果不变。
- `FOLDED_SQL` `false` → `d.duplicate_of_document_id is not null`——操作 1–10 期间镜像恒 null，等价于 false；且该常量仅用于列表折叠过滤。
- `DOCUMENT_COLUMNS` 加 duplicates jsonb 聚合子查询（coalesce '[]'）→ toSummary 的 duplicates=[] 与旧输出相同；不改排序、不绑游标。
- `toDetail` 加第三参 extra：无观察值/任务/关联时 observations=[]、task=null、link=null，与旧形状相同（getDocument/patchDocument 经 shared.ts documentDetail 组装）。
- `lockVisibleDocument`/`applyDocumentPatch`/`transitionDocument` 行为未变（transitionDocument 仅注释改动）。

### C.3 `http/documents.ts`

- 局部助手（partialDateViolations/isPartialDate/requireMembership/sendCreated/versionConflict）原样迁至 `shared.ts`，逐行同一实现（versionConflict 保持 resource='document'）。
- deleteDocument 末尾新增关联解绑（dissolveDuplicateLink + 对方 version+1）：无关联时 dissolveDuplicateLink 返回 null → 空操作；有链接才生效（属操作 9 在 TASK-004 下的INV-007 行为，TASK-003 无链接数据面不受影响）。
- 其余九个操作逐字节未改（diff 仅上述文件级助手迁移与 getDocument/patchDocument 的 toDetail 调用替换，语义等价）。

### C.4 `db/migrations.ts` v3

仅追加 version 3（recognition_tasks / observations / duplicate_links 三表 + 索引 + check 约束，全部纯增量）；v1/v2 的表零改动；应用按 MIGRATIONS 数组版本号顺序，幂等（版本表推进）。对操作 1–10 既有表无任何破坏性改动。

### C.5 `http/validate.ts`

仅新增 `validateIdempotentAction`（requestRecognition 专用）；`validateIdempotentWrite`/`validateJsonBody`/`single` 零改动——操作 1–10 的校验结果不受影响。

### C.6 `package.json`

`services/api` 的 `test:integration` 加入第三个文件（--test-concurrency=1 不变）；`tests/integration` 的 test 脚本同步；README 的 npm test 描述一致。

### C.7 测试未削弱

`slc001.test.mjs` / `slc002.test.mjs` 相对 d20c0db 逐字节未改（git diff 为空）；harness.mjs 仅加可选注入参数（恒等扩展）。复跑中 25 个既有用例（14 + 11）全绿——「操作 1–10 行为断言未变」的重绑 note 属实。

## D. 证据重绑核对 —— 通过

- 四份 TASK-001/003 重绑 JSON（contract/integration）十一字段齐全；spec_digest=6f0bffd4…、code_digest=1b8ab15c…（与复算一致）；exit_code=0；timestamp=2026-12-04T21:09:57+08:00 带时区、六份同刻（同一次干净检出运行）；output_path 存在；cases 与 tasks.json 一致（TASK-003 integration = AC-101/107/108/113/114/117/118）。
- note 尾段重绑句（与 TASK-004 同一次运行：契约 4/4、集成 40/40；操作 1–10 行为断言未变，新增 15 项是操作 11–17 与 INV-007；审查记录另行换绑）经核实属实（见 C.7 与 TASK-004 报告 B.1/E）。开头的历史段（25/25）指 CHG-007 时点那次运行的两文件子集，语义自洽、不冒充本次数字。
- environment 文案如实：/tmp/fh-clean 只读核验 @ b9d57e4、status 干净；日志内证 pg_ctl 路径在 /tmp/fh-clean 下；build 行 source 4053883bcf0c… = 实算 sha256(openapi.json)；「构建后生成物逐字节未变」由本审查员副本独立复现。
- 上轮 IR3-06（environment 重复句）核实已清理：四份 JSON environment 现为单句，无「干净检出 git clone → /tmp/fh-clean 干净检出 git clone」式残留。
- task-003-review-2.json 未被本轮改动，仍绑 fc390c6a…（evidence/README.md 与 tasks.json note 如实写明「暂仅作追溯、待本轮换绑」）。

## E. 独立复跑 —— 一致

`git clone → /tmp/fh-rev-r2 @ b9d57e4`、两处 `npm ci`、`npm run build && npm run test:contract && npm run test:integration`：build exit 0、契约 4/4、集成 40/40（59.3s，其中 TASK-003 关心的 slc001 14 + slc002 11 全部具名通过）；40 个用例标题与 evidence/task-004-integration.log 逐条 diff 为空；副本 git status 全程干净。

## F. 累计 findings（本轮状态，沿用既有 disposition）

| id | severity | blocking | status | title | disposition | review_rounds |
|---|---|---|---|---|---|---|
| IR3-01 | medium | 否 | resolved（维持） | 畸形 URL 绕过统一错误处理 | frameworkErrors 修复体在位（app.ts:61-74/82），本轮零改动；复跑含 AC-010 断言全绿 | 1,2,3 |
| IR3-02 | low | 否 | resolved（规约澄清，维持） | verifying 会话状态不可达 | bf63966 澄清在位，实现一致；本轮无相关改动 | 1,2,3 |
| IR3-03 | info | 否 | open（备查，维持） | 竞态路径孤儿存储对象（GC 巡检预留未启用） | 本轮 maintenance/purge.ts 零改动，无恶化 | 1,2,3 |
| IR3-04 | info | 否 | resolved（规约澄清，维持） | restoreDocument 重放读法 | 澄清文本在位；documents.ts 重放分支（:448-452）未变，零改动即合规 | 1,2,3 |
| IR3T-01 | low | 否 | resolved（维持） | 删除/清除后重放 404 的用例 | slc002.test.mjs 逐字节未改，AC-108 断言原样，复跑通过 | 1,2,3 |
| IR3T-02 | info | 否 | open（备查，维持） | SLC-002 幂等冲突/并发与 v1/v2 游标互斥无直接用例 | 本轮未新增该面用例；共享机制覆盖不变 | 1,2,3 |
| IR3T-03 | info | 否 | resolved（维持） | AC-117 注释与断言不符 | slc002.test.mjs 未改，修正后的注释在位 | 1,2,3 |
| IR3-05 | info | 否 | open（维持） | 框架错误日志含攻击者可控路径文本 | onFrameworkError 的 `req.log.warn({ err })` 仍在（app.ts:72）；接受备查不变 | 2,3 |
| IR3-06 | info | 否 | resolved（本轮核实） | 重绑证据 environment 字段替换残留 | 四份重绑 JSON environment 已为单句（主代理已清理），本轮逐字核对无残留 | 2,3 |
| IR3T-04 | info | 否 | open（备查，维持） | AC-010 直连注入块未断言 requestId↔头相等与头长度 | slc001.test.mjs 本轮零改动，维持「下次触碰 tests/integration 时补」 | 2,3 |
| IR3-07（新） | info | 否 | open | 解析器统一改变操作 1–10 对契约外输入的角落行为 | 与 TASK-004 报告 IR4-04 同源一件事：text/plain 等非 JSON Content-Type 携带有效 JSON 体按 JSON 解析（此前 422 body invalid）、DELETE + application/json + 空体按无请求体继续（此前 400）；双版本探针实证（d20c0db vs b9d57e4，13 种形状一致、3 种差异）；与 app.ts 注释声明的意图一致，契约合规客户端行为零变化，流式 completeUpload 与 413 兜底不受影响。建议：下次触碰 tests/integration 时补两条断言钉住新语义 | 3 |

无阻断项：无假 PASS/假证据、无规约内部硬矛盾、无硬规则违反（审查全程只读仓库，仅新建本报告与共用日志；复跑/探针在 /tmp 副本完成）。

## Limitations

- 本轮为增量复核：只深审 d20c0db→b9d57e4 的 diff、重绑证据与复跑一致性；操作 1–10 的完整语义基线仍是 reviews/003-implementation.md（第一轮）与 003-implementation-2.md（第二轮）。
- 探针覆盖 createFamily/deleteDocument 两代表操作 × 16 请求形状；其余操作共享同一解析层与校验层（代码路径相同），未逐一探针。
- 门禁当前 4 条 FAIL（TASK-001/003 各 ×2「缺当前代码证据」）是审查记录待换绑的诚实中间态；本报告出具并由主代理挂接 task-003-review-3.json 后应清零，届时以门禁输出为准。

## 结论

TASK-004 实现对操作 1–10 的影响核实完毕：既有 25 个用例的断言逐字节未动且全绿、共享层改动仅解析器统一（3 处契约外角落差异，记 IR3-07 备查）与空操作化的识别执行器接入、迁移 v3 纯增量、校验器零改动；重绑证据真实且绑定当前摘要。**verdict: ready**（0 阻断；新增 1 info）。
