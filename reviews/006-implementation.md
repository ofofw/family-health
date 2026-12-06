# TASK-006「Android 疑点核对」（SLC-002）第一轮实现审查报告

- 审查员：独立审查员（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。只读审查；主仓库未修改任何受跟踪文件，实验只在服务器一次性克隆与本机临时目录完成，全部命令与退出码见 `evidence/task-006-review.log`。
- 审查日期：2026-12-06（+08:00）。

## 1. 所审 HEAD 与三项摘要

| 项 | 值 | 复核结果 |
| --- | --- | --- |
| 所审 HEAD（证据提交） | `cb36bc1539152636e3adefbb4d0157e71525659d` | 一致，工作树干净 |
| 代码 HEAD | `3d25be01dfcc18f5d8765cab234a55900fa04b81`（`git rev-parse 3d25be0`） | 一致；证据绑定它 |
| 提交链 | `bf25f67..3d25be0` 24 个提交 | 含合并提交 `7aef077`（并入未审的 `67e516e`）与中断审查修补 `6964aee/e285eee/b297052/f3fbecd/3d25be0`，均已独立审查 |
| 增量 | 27 个文件，+2957/−202（`git diff --stat bf25f67 3d25be0 -- apps/android tests/android`） | 与主代理声明一致 |
| SPEC `--digest` | `23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416` | 一致（`git archive cb36bc1` 干净导出复算） |
| `--task-digest` | `bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d` | 一致 |
| `--code-digest TASK-006` | `6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270` | 一致（allowed_paths `apps/android/`、`tests/android/`；TASK-002/005 同范围同值） |

服务端零改动核实：`git diff bf25f67 3d25be0 -- services/ tests/integration specs/` 仅 `specs/tasks.json`（TASK-006 转 in_progress 的证据/状态提交），`services/` 与 `tests/integration/` 零改动。

当前门禁中间态（预期，不计 finding）：`python3 tools/check_specs.py` 8 FAIL，全部为「TASK-002/TASK-005 缺当前代码证据」（TASK-006 改动同范围文件后旧代码证据过期，主代理收口时同批重绑，先例与 note 一致）；`python3 -m unittest discover -s tools/tests` 36 个测试 1 失败（`test_baseline`，原因同上），其余通过。与主代理声明完全一致。

## 2. 主代理 7 条声明逐条核实

### 声明 1：规约对齐（AC-110）——属实
- 服务端契约已在 `tests/integration/slc002-review.test.mjs:265`（AC-110 用例）钉住：重跑后 confirmed/dismissed 行一字不动、dismissed 行原样保留但不出现在结果集、识别结果里的数值**全部**作为新的 pending 行再次提出（断言 `newPending` 与替身全部输出 deepEqual，含同名已确认/已驳回的）、资料 version 不变、重新 needsReview。
- `services/api/src/db/observations.ts:82-84` 注释与 SQL（`status <> 'dismissed'`）证实「已驳回的观察值不出现在任何结果集」。
- 客户端实现与文案按此契约分叉：`ReviewIntegrationTest` 重跑断言（confirmed 行保留 version=2、dismissed 行不在结果集、pending 全部再次提出且 version=1）与 `Slice002DeviceTest`（界面驳回一条再次提出的数值 → 再识别 → 该数值按契约再次提出 → 全部确认）一致；数值驳回文案 `review_observation_dismiss_text` 只承诺「不再出现在待核对里，也不进入趋势与摘要」，字段文案 `review_dismiss_dialog_text` 才承诺「重跑识别也不会再提出来」（字段 dismissed 后识别不写入，与切片 INV-004 一致）。对话框内不含「重跑」字样有用例钉住。**无削弱。**

### 声明 2：客户端 409 语义——属实
`HttpFamilyApi.toApiError` 409 分支按 `Error.code` 细分：`IDEMPOTENCY_IN_PROGRESS`→InProgress（带 Retry-After）、`VERSION_CONFLICT`→必须带 conflict（缺失即 `Unexpected`，不猜版本）、`STATE_CONFLICT`→StateConflict、其余→IdempotencyConflict。与 openapi.json 的 `Error.conflict`（`VersionConflictDetail`：resource/id/expectedVersion/currentVersion，仅 VERSION_CONFLICT 返回）与 `x-idempotency` 规则一致。`ApiError.outcomeUnknown = Network || Unavailable || InProgress`（既有一行，未变）。ViewModel 侧幂等键由 `ReviewViewModel` 持有（`PendingAction`：同键 + 同 payload 重放；`retryAction` 原样重发），PATCH 无幂等键靠 expectedVersion——与声明一致，且被 `ReviewApiTest`（请求形态、缺 conflict→Unexpected）与 `ReviewIntegrationTest`（同键重放原响应、同键不同载荷→409 IDEMPOTENCY_CONFLICT）双向钉住。

### 声明 3：版本冲突的两种来路——属实，无漏提示路径
- 服务端顺序核实：`services/api/src/http/documents.ts:383-404` 先请求体/date 字段校验（422）再比 expectedVersion（409）——「别人已采纳候选后旧页面 ACCEPT 得 422 而非 409」属实（不在本任务范围，只读核对）。
- 客户端：`ReviewViewModel` 在 `write()` 发起时记录 `basedOnVersion = doc.version`；422 Invalid 分支保留它并 `refreshWith(null, violations)`；`reload()` 成功时若发现版本已前进则转 `ReviewNotice.CONFLICT` 并清空 violations，否则原样显示 violations。真 409 走 VersionConflict 分支同样刷新 + CONFLICT 提示。
- 清空时机逐分支核对：成功分支清空（`pending = null; basedOnVersion = null`）；VersionConflict/StateConflict/NotFound/outcomeUnknown（幂等与普通两分支）/else 分支都清空；Invalid 分支按设计保留（供随后的 reload 做 stale 判断）。唯一「basedOnVersion 存活更长」的路径是 Invalid 后的 quiet reload 失败（网络抖动）：violations 原样显示、无 CONFLICT 提示，直到下一次 reload 成功才转 CONFLICT。这是网络失败时的短暂降级且自愈，不构成「漏掉提示」的实现缺陷；变异 1 证明删除 stale 判断后该路径红。**没有能把 422 violations 原样显示而永久漏掉「刚被别人改过」提示的路径。**

### 声明 4：设备用例的排练分支——见第 8 节明确判断（结论：不构成验收期望削弱）

### 声明 5：服务端观察（只记录）——属实
(a) `GET document`（`services/api/src/http/shared.ts documentDetail`）分多条语句读资料行与任务行，READ COMMITTED 下可短暂读到「任务已结束、资料仍 processing/无候选」；测试侧适配为 `awaitRecognition` 同时要求 `task.status` 与 `doc.recognitionStatus` 都不在 queued/processing（`ReviewIntegrationTest` 与 `Slice002DeviceTest` 各一份，注释一致）。重跑场景 `Slice002DeviceTest` 还加了 `task.id != previousTask` 防止拿到旧任务。(b) 第 3 条的 PATCH 顺序如上。两处均只做客户端/测试适配，服务端未改（零改动已核实）。

### 声明 6：其他——逐项属实
- ac119 在档标题按去扩展名匹配：`Slice001DeviceTest` 用 `docTitle(it.substringBeforeLast('.'))`（服务端 `defaultTitle` 去扩展名生成标题），且容错「 · 待核对」后缀的场景在 `Intake.kt` 的 marker 拼接不影响 `docTitle` 的 substring 匹配（`hasText(..., substring = true)` 系）。
- `assertTouchTargetAtLeast48dp` 先 `runCatching { performScrollTo() }`（滚出视口的节点 boundsInRoot 为 0，滚入后再量；不可滚的父级失败属正常），失败时打印带边界的语义树。
- 观察值顺序按名字核对（`setOf`/`associate`/`first { it.name == … }`），与服务端 `order by o.page, o.created_at, o.id` 不保证名字顺序一致。
- `run-device.mjs` `[db]` 终态断言（sessions 3×saved、documents 版本 `1,3,5`、observations confirmed 4 + dismissed 1）与注释一致——变异 5 实证：把期望改回 `1,3,4` 后 6 个用例全绿但 `[db]` 红EXIT=5，证明断言真实执行且终态与注释吻合。
- 改值按钮文案：日期/医疗机构（填写类，set 自由文本/日期）已确认后为「改填」（`review_refill_action`），归属成员/资料类型（单选对话框）为「改选」（`review_change_action`）——`DocumentReviewScreen` 的 `changeLabel` 分支与 `e285eee` 修补一致。

### 声明 7：中断审查中间观察引出的修补——全部修对，未发现引入新问题
- (a) 数值驳回文案用例：`Slice002DeviceTest` 初始状态打开数值「驳回」对话框，断言 `observationDismissText` 出现、对话框内无「重跑」、取消后按钮数与接口状态不变；重新识别后经界面真实驳回一条再次提出的数值（待核对 2→1、被驳回条从页面消失、更正按钮 3 个=2 确认+1 待核对、无「全部确认」），再识别验证它按契约再次提出（待核对回到 2、更正 4 个），最后「全部确认（2 项）」（4 条 confirmed、needsReview=false）。`run-device.mjs` `[db]` 断言改为 confirmed 4 + dismissed 1、版本注释 5——与界面流程逐位对应（变异 5 交叉实证）。**遗留文档不同步（IR6-01，见 findings）。**
- (b) `ObservationRow` 的 dismissed 防御分支：`status == "dismissed"` 显示 `review_observation_dismissed`（「已驳回」），不再落 `else` 的「待核对」。按契约（`Document.observations` = pending + confirmed）该分支不会被触发，注释已说明，语义安全。
- (c) `ReviewQueueViewModel.loadMore` 修法核实为正确：`generation` 代次校验（refresh 递增、loadMore 记录发起代次、不符丢弃）、按 id 去重（`LazyColumn` 以 id 作键）、`loading || loadingMore` 守卫。5 个新用例名实相符且变异 4a/4b 分别红在预言用例（其余用例不受扰）。关于遗留竞态的独立分析：
  - `refresh()` 与 `loadMore()` 共用 `job` 引用：唯一效果是 refresh 能取消进行中的 loadMore（期望行为，`a_page_requested_before_a_refresh_is_not_appended` 钉住）；refresh 先 cancel 再重新赋值，无「误取消自己」路径；loadMore 不会取消 refresh（守卫先行）。主线程调度器下状态写入串行，无并行写。**无问题。**
  - `markPreviousForRefresh` 触发的刷新：`savedStateHandle` → StateFlow → `LaunchedEffect(refreshRequested)` 消费（refresh 后立即置 false）；REVIEW_QUEUE 与 PATIENT 各自的 entry 各持一个 handle，互不串扰；重复触发需再次写入 true（仅核对页 changed 返回时发生）。消费即时，无重复刷新或漏刷新路径。刷新后 LazyColumn 滚动位置按键保持/clamp，非正确性问题。
  - 等待方式（`awaitUntil`：`scheduler.advanceUntilIdle()` + 5ms 轮询 + 10s 上限）：MockWebServer 在真实线程响应、续体由调度器推进，轮询粒度远小于被等待状态的变化周期；条件均为状态机条件（`loading/loadingMore/cursorRequests`），不依赖时序假设；排练两次独立复跑均稳。**偶发风险低，可接受。**

## 3. 增量逐文件审查（27 文件全部过目，重点如下）

- **core-api**：`ReviewModels.kt`（新，159 行）与 openapi `Document/Observation/RecognitionTask/PartialDate/Candidate/SourceFileRef/DuplicateLink` 逐字段一致，`explicitNulls=false` 下可空缺失按 null；`DocumentApi.kt` patch/confirm/dismiss/requestRecognition/listNeedsReview 请求体与路径同契约（PATCH expectedVersion+anyOf、confirmations items 1–200、dismissals expectedVersion、recognition-requests 空 `{}`、`status=active&needsReview=true&includeDuplicates=false`），响应一致性校验严格（patch 版本必须恰好 +1、confirm 逐项 status/version 校验、dismiss status/version 校验、listNeedsReview 校验 family/status/needsReview/uuid）；`ApiError.kt` VersionConflict 必带 conflict、StateConflict/InProgress/IdempotencyConflict 细分；`Model.kt` ConflictDetail 与契约 `VersionConflictDetail` 字段一致；`HttpFamilyApi.kt` 409 细分见声明 2。更正能力子集（不含 name/referenceRange/flag）是 UI 决策，契约允许，不违反。
- **UI**：`ReviewViewModels.kt`（轮询 1.5s×40 上限、幂等 PendingAction、冲突/GONE/刷新提示、错误分支全枚举、names 加载失败不阻塞、busy/loading/doc 空守卫、`finally` 复位 busy）；`DocumentReviewScreen.kt`（对话框状态互斥清晰、busy 期间全部动作按钮 `enabled=!busy`、驳回先经确认对话框、数值与字段文案分叉、更正对话框清空/赋值互斥且本地校验、识别中隐藏重跑入口防 409、候选明确标「识别为…（可信度 N%）」不当事实、`review_candidates_hint`/`review_summary` 明示「不进入趋势与摘要」）；`ReviewQueueScreen.kt`（分页按钮/加载中/末尾提示/错误可重试/空态、行只显示标题+已确认归属日期摘要、`items(key=id)`）；`AppRoot.kt`（路由段数区分队列/详情、`markPreviousForRefresh` 只在 changed 时置位、PATIENT 侧同步接入）；`FamilyScreen.kt`（待核对入口固定列表最前、断言有用例钉住）；`Intake.kt`（归档后自动发起识别、失败不影响归档、needsReview 标记、回收站态不可点入核对）；`components.kt`（VersionConflict/StateConflict 文案）。
- **strings.xml**：+94 行，与界面逐条对应；驳回文案分叉、冲突提示、重试提示文案与契约语义一致。三条未使用（IR6-02）。
- **测试**：`ReviewApiTest`（10 用例）、`ReviewIntegrationTest`（2 个大用例）、`ReviewQueueViewModelTest`（5 用例，Robolectric + `StandardTestDispatcher` + MockWebServer，理由 3d25be0 注明）、`DeviceTestSupport.kt`（基类抽出，Slice001 重构后语义等价、diff 全为搬迁）、`Slice001DeviceTest`（189 行减为 38 行框架）、`Slice002DeviceTest`（新，流程与断言见声明 7a）、`run-device.mjs`（排练跑两个测试类、`[db]` 终态断言）、`README.md`、`app/build.gradle.kts`（测试 JVM 固定 UTF-8；补 coroutines-test 与 mockwebserver）、`device/build.gradle.kts`（依赖 :core-api 仅供接口准备数据）。`67e516e` 过滤器修正（`addDataType("*/*")`）：技术上正确——`OpenMultipleDocuments` 的 intent type 恒为 `*/*`，IntentFilter 不声明 dataType 不匹配、会拉起真实 DocumentsUI；只改拦截过滤器声明，block=true 返回夹具结果与 ac119 全部断言不变，**不削弱 ac119**。

## 4. 测试审查

- **覆盖**：409 四类（VERSION_CONFLICT 带/不带 conflict、STATE_CONFLICT、IDEMPOTENCY_CONFLICT 在 MockWebServer 与真实服务端两层；IN_PROGRESS 在 HttpFamilyApiTest 分类层）、幂等重放（识别同键同任务、确认同键原响应、同键不同载荷 409）、AC-110 重跑（服务端 slc002-review:265 + 客户端 ReviewIntegrationTest + 排练三层钉住）、并发无写入（字段 409、整批 409 指向第一项、越权 404 不写入）。**无空缺值得阻断。**
- **名实相符**：`ReviewQueueViewModelTest` 五个用例与名称一致；`Slice002DeviceTest` 流程（入口位置→列表行语义→核对页按钮/触控→数值驳回文案→取消不改状态→字段驳回→采纳→并发之一 422+stale→并发之二 409→更正→确认→全部核对完成→重跑不覆盖→界面驳回一条→再识别再次提出→全部确认→返回刷新）名实相符，断言无放松（每步界面断言均伴接口状态断言；触控 ≥48dp、角色、onClickLabel 全程断言）。
- **变异验证 5 组**（服务器一次性克隆，全部红在预言处，命令与红点见 `evidence/task-006-review.log`）：
  1. 去 stale 判断 → 排练 Slice002 红（conflictNotice 15s 超时；[db] 版本停在 4 佐证 422 无提示路径）；
  2. VERSION_CONFLICT 误映射 StateConflict → ReviewApiTest.conflicts_are_classified… 红（HttpFamilyApiTest 同类断言连带红，正向）；
  3. 数值驳回对话框套用字段文案 → 排练 Slice002 红（observationDismissText 超时；[db] 停在 v1/pending 2 佐证停在对话框）；
  4a. loadMore 去重删除 → a_document_present_in_both_pages_appears_once 红（其余 4 绿）；
  4b. loading 守卫删除 → loadMore_is_ignored_while_a_refresh_is_in_progress 红（其余 4 绿）；
  5. （可选）运行器期望 1,3,4 → 用例全绿但 [db] 终态红 EXIT=5（实证终态断言真实执行、真实终态 1,3,5 + 4 confirmed/1 dismissed）。

## 5. 独立复跑结果

| 运行 | 环境 | 结果 | 与绑定日志比对 |
| --- | --- | --- | --- |
| `node tests/android/run-integration.mjs` | 服务器一次性克隆 @ cb36bc1 | RUNNER_EXIT=0；72 PASSED（46+17+9）、失败 0、跳过 0；写入增量 `{"patients":7,"families":1,"memberships":1}`；RESULT PASS | 72 个用例标题逐一比对完全一致；用例数、增量、RESULT 与绑定日志一致 |
| `node tests/android/run-device.mjs --rehearse --mode normal` | 同上 | REHEARSE_EXIT=0；Slice001 5 + Slice002 1 全 PASSED；RESULT PASS | 与 `task-006-rehearsal-normal.log` 一致 |
| `npm run build && test:contract && test:integration`（/tmp/fh-clean @ ff807f2，服务端代码与 3d25be0 等价） | 本机 | 契约 4/4、集成 43/43（= slc001 15 + slc002 12 + slc002-review 16），exit 0 | 本任务不改服务端，回归通过 |

## 6. 证据核对（E 项）

`evidence/task-006-integration.json` 逐字段核实：`spec_digest`/`code_digest` 与干净检出复算一致；`cases` = AC-102/AC-110/AC-120 与 tasks.json 一致；`exit_code`=0 与日志 `RUNNER_EXIT=0` 一致；`output_path` 存在且含全部所述内容；`timestamp` = 2026-12-06T20:23:25+08:00 与日志末行 `end=2026-12-06T20:23:25`（pg 收尾同时戳）一致，非文件 mtime（20:28:39）；`environment` 与日志头部（fh-android-work detach 3d25be0、JDK 17、Node v24.22.3、embedded PostgreSQL、无真机/模拟器）一致；`note` 与实际实现/排练限制一致。排练日志两份均标注「JVM 排练（Robolectric，不是设备证据）」，JSON 的 `layer` 仅 integration，排练日志以 `supporting_logs` 附上且不作证据——与 TASK-005 先例（`task-005-rehearsal-*.log`）一致，符合 DEC-022「排练不作证据」。无「本机/真机」冒充路径。**无假证据。**

## 7. Findings

| id | severity | blocking | status | title | detail | recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| IR6-01 | medium | no | open | `tests/android/README.md:59` 终态描述与运行器断言不一致 | README 写「资料 3 份在档且版本为 1/3/4、核对用例的数值 4 条已确认」，而 `run-device.mjs:318` 断言 `1,3,5` 且 observations 为 confirmed 4 + **dismissed 1**（ dismissed 一条未提）。系声明 7(a) 修补（版本 4→5、新增界面驳回）漏改文档；TASK-008 执行者按 README 预期会误判 | 收口提交把 README 该行改为「版本为 1/3/5、核对用例的数值 4 条已确认 + 1 条已驳回」 |
| IR6-02 | info | no | open | 三条新增字符串资源无引用 | `review_confirmed`、`review_unknown`、`review_patient_required` 在代码中零引用（grep 全 app 源码） | 下次触碰时删除或注明保留原因 |
| IR6-03 | info | no | open | `DocumentReviewScreen.kt:472-473` KDoc 错位 | 「更正数值：数值必填……」的 KDoc 实际描述的是下方 `CorrectDialog`，却紧贴 `Dismissal` 类声明（与第二条 KDoc 连排），未附着任何声明 | 收口时挪到 `CorrectDialog` 上方 |
| IR6T-01 | info | no | open | `Slice002DeviceTest` 以固定索引定位数值按钮 | `click(clickables("驳回")[3])` 等按「3 个候选字段 + 2 条数值」的位置顺序取按钮，依赖夹具恒有 3 个字段候选；注释已说明，夹具固定时正确，但夹具变化会静默点错对象 | 可选：按行内文字组合定位（如 `hasAnyAncestor(含"血小板计数"的行) and hasText("驳回")`），或在夹具变更检查单里记一笔 |

**无阻断项。** 未发现假 PASS/假证据、规约内部硬矛盾或硬规则违反（AGENTS.md 规则 5「不得为迁就实现而削弱期望」专项核对：排练分支见下节判断，测试断言逐条与 AC/契约对照无放松；凭证零入档）。

## 8. 对声明 4 的明确判断：排练分支不构成「验收期望削弱」

判断依据三点：

1. **完成门槛不含设备层**。DEC-022：Android 功能任务完成门槛 = integration + independent_review；「设备用例随功能任务写入 tests/android/device 并在 JVM 排练」，设备验收归 TASK-008/AC-404。排练本来就是上设备前的自查，不是任何层级的证据——排练分支的差异不进入 TASK-006 的验收。
2. **被替换与被保留的东西**。两处排练分支替换的都只是「输入手段」，不是「被验证的行为」：
   - 更正数值：排练经接口发出**同一个** `confirm` 请求（同 ConfirmationItem 构造），然后 `reopenDocument()` 重新进入页面，断言界面显示更正后的值（`108 μmol/L`、summaryOne）且接口状态（confirmed/value 108/version 2/confirmedAt）成立——「确认生效并在界面如实显示」这条行为链在排练中完整验证；被推迟到真机的只有「在对话框文本框里打字」这一输入动作本身。
   - 并发之二：排练改走「按旧版本改选资料类型」——仍是**界面发起的旧版本写入**（单选对话框，无文本框），经过与真机路径完全相同的代码路径（`writePlain` → 服务端 409 VERSION_CONFLICT → `refreshWith(CONFLICT)` → 提示 + 刷新），断言相同（冲突提示、字段结论不变、版本 5）。冲突处理的界面行为无一被跳过。
   - 两处的 else 分支（真机：填写日期对话框输入、更正对话框输入）写回同一份用例源码，TASK-008 的 AC-404 在模拟器三模式下会执行到。
3. **说明到位**。`tests/android/README.md` 明确记载 Robolectric 对话框输入框限制（AppNotIdleException）与两处替换及「真机执行时都走对话框界面，终态断言相同」；用例 KDoc 与分支内注释同口径；证据 JSON note 同步。可比对的替代做法（如排练里用 `performScrollTo` + 语义动作直接驱动对话框内文本框）不可行——主代理已用探针实证 Compose 在 Robolectric 下永不空闲后删除探针（提交 8180c1f），当前做法是记录在案的最小偏离。

结论：**接受，不构成验收期望削弱**。唯一的注意义务是 TASK-008 必须真实验证这两处对话框输入路径（AC-404 用例即同一份源码，天然覆盖；建议 TASK-008 审查时把「对话框路径在模拟器上真实走过」列为核对点），以及 IR6-01 的文档不同步在收口时修正。

## 9. 结论

TASK-006 实现与测试对切片 002 规约、openapi 契约与 AC-102/110/120 的期望逐项对齐；7 条声明全部属实；未经审查的合并提交与中断修补均独立核实无引入问题；变异验证 5 组全部红在预言处；集成运行器与 JVM 排练独立复跑与绑定证据一致；证据 JSON 真实且绑定当前摘要；无阻断项。TASK-006 可在 IR6-01 的文档修正随收口提交处理后转 done（该修正不涉代码与摘要变化，不要求复审）。

verdict: TASK-006 = ready
