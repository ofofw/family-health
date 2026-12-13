# TASK-011「Android 查档、全家搜索、指标视图与关注」实现独立审查

- 所审提交：代码 **fc3376c**（`git diff --stat 7e6fc4c fc3376c` = 27 个文件、+3950/−23；其中 apps/android/ 与 tests/android/ 26 个，specs/tasks.json 1 处为 TASK-011 status planned→in_progress 的实现登记），证据 **b2aaa09**（只新增 evidence/task-011-*.{json,log} 四份）。审查开始时主仓 HEAD=b2aaa09、工作区干净。
- 审查日期：2026-12-14（+08:00）。审查员：独立审查子代理（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。
- 操作日志：evidence/task-011-review.log（全部命令与关键输出、退出码、变异 diff、服务器清理证据）。
- 环境：本机无 JDK/SDK——摘要与门禁在一次性克隆 /tmp/fh-review-t11 实算（已删）；变异在构建服务器一次性克隆 /home/fhdev/fh-rev-t11 @ fc3376c（root@1.15.62.20，runuser fhdev，已删，/home/fhdev/fh-android-work 全程未动）。

## 结论先行

**verdict: ready**，阻断项 **0**；非阻断 6 项（IR11A-01 minor、IR11A-02 info、IR11A-03 minor、IR11A-04 info、IR11A-05 low、IR11A-06 minor——IR11A-06 属 TASK-010 范围）。AC-616~620 保持 specified，设备验收（AC-405）按 DEC-022 由 TASK-012 承担，本任务门槛（integration + independent_review）已满足。

## 1. 所审 HEAD 与三项摘要（/tmp/fh-review-t11 干净检出复算）

| 项 | 复算值 | 与证据 JSON 比对 |
| --- | --- | --- |
| SPEC `--digest` | `650cdfa116b236fa88104dfa1f1655bde58718f44e452ca4bc8086fbbbea8aed` | = task-011-integration.json spec_digest ✔ |
| TASKDEF `--task-digest` | `21d9cda9bd14228c21f215298ca446ca32b2adbe3c9e7143144c6205a59db0e8` | 与 CHG-010 以来一致（fc3376c 只改 TASK-011 status） |
| CODE `--code-digest TASK-011` | `c91149a21f9ec1db3516331160bab79a81b1b06e3056384edd4978475e9b83ed` | = task-011-integration.json code_digest ✔ |

`git status` 干净（克隆 0 改动；主仓审查结束 `git status --short` 仅新增本审查 4 个交付文件）。门禁现状（b2aaa09）：exit=1，20 条 FAIL 全部为五个 done 任务「缺当前代码证据」（IR10A-01 记录的重复行翻倍），无规约过期类——即代码摘要已变的预期中间态，由第二部分重绑（reviews/013）处理。

## 2. 范围核对

- 27 个文件 = allowed_paths 内 26（apps/android 16 + tests/android 9）+ specs/tasks.json（TASK-011 planned→in_progress）；services/、tests/integration、其余 specs/ 零改动 ✔
- b2aaa09 只追加四份证据文件 ✔；证据 JSON 的 command/exit_code=0/output_path/supporting_logs 与落盘文件一一对应 ✔

## 3. 契约一致性（对照 openapi.json 与切片 006）

- **请求形态**：search() 发 `status=active`、`includeDuplicates`、`patientId`（查报告固定成员；全家搜索不发）、`q`（去首尾空白后非空才发，与契约「去除首尾空白后为空视为未传」同口径）、`documentType`、`dateFrom`、`dateTo`、`cursor`（DocumentApi.kt:212-223；SearchApiTest 逐参数断言）。全家搜索不含 `unassigned`——待归档以 patientId 缺省表达，符合切片「家庭页搜索全家不带 patientId、结果含待归档」。
- **本地校验**：InputValidation.search()（InputValidation.kt:54-63）q 按码点 ≤120、dateFrom/dateTo 须真实日历日期、from>to 记 dateFrom invalid；违例不发请求且清掉旧结果（SearchApiTest：121 码点拒、😀×60+血×60=120 码点发、2025-02-30/日期颠倒本地拒）。与切片 §失败语义逐条同口径 ✔
- **响应严格校验**：listDocuments 校验 familyId/status/patientId/UUID/needsReview + 带关键词时每份必带 match 且 `(field==page_text) ↔ (sourceFileId!=null && page!=null)`（DocumentApi.kt:192-204）；indicatorResults 校验回显 name/unit + `plottable ↔ (numericValue!=null && observedOn 精度==day)`（263-265）；listFollows/unfollow 校验 familyId/patientId/剩余不含被取消项；follow 校验响应与请求一致 ✔
- **错误体**：HttpFamilyApi.toApiError 映射顶层 {code,message,requestId,violations}；404 不区分存在性与无权、requestId 透传有断言 ✔
- **followIndicator**：显式 `{"name":…,"unit":null}`（unit 键必给，契约 FollowCreate required）+ Idempotency-Key；重试沿用同键同载荷（IdempotentCreate.Retryable 语义 + IndicatorViewModelTest.an_unknown_outcome_is_retried_with_the_same_key 逐字节断言两次请求同键同体）✔
- **关注账号私有**：客户端只读/写调用账号自己的资源（listFollows 无他账号形态）；隔离语义由 SearchIntegrationTest（真实 API，两账号互不可见、取消他人 404、各关注同分组互不计数、同键重放同 id、重复 409、越界分组 422）钉住 ✔
- **未发现私造字段/默认值/状态/权限例外**；类型选择器 "all" 在 UI 层映射为 null 不发送；includeDuplicates 默认 false 与契约一致。

## 4. 逐 AC 核对表

| AC | 实现落点（文件:行） | 钉住它的测试 | 覆盖性质 |
| --- | --- | --- | --- |
| AC-616 患者查报告 | PatientScreen.kt:149-151（查报告入口）；SearchScreen/SearchViewModel；SearchResultRow 日期精度+标题+命中字段（SearchScreen.kt:242-279, 283-289）；正文命中来源页按钮（266-268）；清空关键词只按类型/日期查（SearchQuery.keyword）；返回不丢（VM 按 key 保留 + rememberLazyListState + refreshInPlace 静默刷新 100-103） | Slice006DeviceTest ac616…（排练 normal+large-font）：无条件列表/精度标注/关键词防抖后命中/类型与日期筛选/原件翻页返回后关键词与结果仍在/打开资料再返回；SearchViewModelTest.keyword_waits…、refresh_in_place… | 设备用例经 JVM 排练验证（真机在 TASK-012）；VM 层单元；集成层 SearchIntegrationTest.search_hitFields… |
| AC-617 全家搜索 | FamilyScreen.kt:125-126（入口）；SearchScreen patientId=null 分支（行上成员称呼/待归档 260）；无结果 vs 失败分显（171-179：`error!=null&&items 空`→ErrorPanel，否则空态文案） | Slice006DeviceTest：搜索全家条目、行显示成员：种子患者02/待归档、无结果空态提示、按成员称呼命中两条；SearchViewModelTest.family_search_resolves_member_names；SearchIntegrationTest 全家含待归档、跨家庭 404 | 排练+集成 ✔；**「请求失败不显示为没有结果」的 UI 级映射无用例行使**（失败分支只有 VM 状态级断言）→ IR11A-04 |
| AC-618 旧响应丢弃与 404 清空 | SearchViewModel.kt:72（generation）、105-131（代次丢弃+404 清空 SearchState）、133-158（loadMore 代次守卫） | SearchViewModelTest.a_stale_response_is_discarded、not_found_clears_items_and_snippets；排练用例不含此 AC（合理：并发时序是 VM 层行为） | 单元 ✔；**丢弃分支未被确定性咬住**（变异 m1a 全绿，见 §5/IR11A-01）；404 清空被 m1b 证明钉住 ✔ |
| AC-619 指标视图 | IndicatorsScreen.kt（分组列表/散点/不可比分区/无结果空态 109）；IndicatorGroupState.plottable/nonPlottable 分区（IndicatorViewModels.kt:202-214）；ScatterChart 无连线（只 drawCircle，327-400）；点选回资料/来源页（ResultRow 288-320） | Slice006DeviceTest：散点图 1 点不连线、年精度按原文列出并说明原因、查看来源页进原件第 1 页、无已确认结果空态（indicators_empty）；IndicatorViewModelTest.group_state_partitions…（m4 证明钉住） | 排练 ✔ + 单元 ✔；「暂无已确认结果」文案与 AC 引文不一致 → IR11A-05 |
| AC-620 关注入口 | PatientScreen 指标入口；IndicatorsScreen FollowButton（已关注只取消 160-166）；IndicatorViewModels.FollowAction（幂等创建/409/422/重试 54-96）；无已确认结果不提供关注（groups 为空时整个分区不存在） | Slice006DeviceTest：关注→按钮变「已关注，点此取消」→再点取消→listFollows 终态空；已关注不再发关注（单元 a_followed_group_is_only_unfollowed）；账号隔离只在集成层（SearchIntegrationTest，真实 API 两账号） | 排练（单账号）+ 单元 + 集成 ✔ |
| （支撑）原件页 | OriginalScreen.kt（页数取登记值 107-117 + 渲染器兜底、翻页本地夹紧、404 面板、渲染软失败） | OriginalScreenTest 5 例（m2 证明页数来源被钉住）；Slice006DeviceTest 翻页断言 | 单元 + 排练 ✔；404 路径单元覆盖 ✔ |

页数来源符合切片意图的说明：切片只要求「正文命中给出 sourceFileId 与 page」「命中处能翻到原件的那一页」。实现以资料详情登记的 SourceFileRef.pageCount 为准、渲染器回报兜底：命中页码直接来自服务端 match.page（不受渲染影响），PDF 渲染失败时「仍知道命中在第几页、仍能翻页」由登记页数保证——OriginalScreenTest 第 2 例正是这个意图的钉子；404（资料/原件不可见）走错误面板不给内容 ✔。

## 5. 变异验证（服务器一次性克隆 @ fc3376c；补丁未入库，用后还原）

| # | 变异内容 | 命令（gradle 任务 / --tests） | 结果 | 判定 |
| --- | --- | --- | --- | --- |
| m1a | SearchViewModel.kt：移除 AC-618 丢弃机制（search() 的 `job?.cancel()` 与 `started!=generation` 丢弃） | `:app:testDebugUnitTest` `…SearchViewModelTest` | **BUILD SUCCESSFUL，7/7 绿，exit=0** | **未变红** → IR11A-01：用例时序下旧响应续体被提前排空（setBodyDelay 只延迟 body）并被新结果整体覆盖，用例钉住「终态=新结果」而非「丢弃」分支 |
| m1b | SearchViewModel.kt：404 分支改为只记错误不清空 | 同上 | exit=1；`not_found_clears_items_and_snippets` **FAILED**，其余 6 绿 | ✔ 红在预言处 |
| m2 | OriginalScreen.kt：登记页数永不匹配（`firstOrNull{false}`，网络形态不变） | `:app:testDebugUnitTest` `…OriginalScreenTest` | exit=1；`page_count_comes_from_the_registered_original_even_if_rendering_fails` **FAILED**，其余 4 绿 | ✔ 红在预言处（实现期修复①有测试咬住） |
| m3 | DocumentApi.kt：followIndicator 无单位时省略 unit 键 | `:test-api:test` `…IndicatorApiTest` | exit=1；`followIndicator_sendsIdempotencyKey_andExplicitNullUnit_decodesFollow` **FAILED**，其余 9 绿 | ✔ 红在预言处 |
| m4 | IndicatorViewModels.kt：不可比原因全归定性（删 month/year 分支） | `:app:testDebugUnitTest` `…IndicatorViewModelTest` | exit=1；`group_state_partitions_plottable_and_non_plottable_results` **FAILED**，其余 7 绿 | ✔ 红在预言处 |

每个变异后 `git checkout -- .` 还原并核对干净；结束整克隆删除、守护进程清理、取证工作区未动（日志 §8）。未做集成/排练层的额外变异：上述五个目标（4 红 1 绿）已覆盖派工要求的行为面，且 Slice006DeviceTest 的终态断言（版本/关注终态）已由排练运行与 [db] 断言交叉印证。

## 6. 证据日志核对（与 evidence JSON 逐项）

- 三份日志 `git: fc3376c…（工作区干净）` ✔；集成日志 `db: server_encoding=UTF8` ✔；`RESULT PASS` 与 `[db] 写入增量` 期望值一致（集成 {patients:7,families:1,memberships:1}；排练 {patients:1,families:0,memberships:0}）✔
- 116 PASSED（FAILED 0；3 处 SKIPPED 为 Gradle 任务行非测试）；分层计数 68+19+29 与分套件计数逐项相符 ✔（注：现行 task-002-integration-t6.json note 把 PatientListControllerTest 记为 11，两份日志实为 12——历史 note 笔误，见 reviews/013 IR11B-02）
- 排练两模式各 7/7（Slice001 5 + Slice002 1 + Slice006 1），用例名单逐条一致 ✔
- note 覆盖声明抽查：每个「由 X 钉住」都能在测试源找到对应断言（§4 表）；两处实现期修复属实且有钉子（m2/排练断言）；「无结果与失败提示不同由 SearchViewModelTest 覆盖」的表述与事实一致（状态级覆盖，UI 级缺——IR11A-04 已如实记）
- 运行器 UTF-8 修复：问题真实（五任务旧日志均 SQL_ASCII；MATCH_SQL position()/substr() 按字符计依赖 UTF8）、修法最小（仅 initdb/启动期设 LC_ALL，启动后校验非 UTF8 响亮失败，env 还原）、未掩盖其他编码假设 ✔

## 7. 发现清单

| ID | severity | blocking | status | 标题 | 要点与建议 | 归属 |
| --- | --- | --- | --- | --- | --- | --- |
| IR11A-01 | minor | 否 | open | `a_stale_response_is_discarded` 未钉住「丢弃」分支（m1a 全绿） | 变异移除 cancel+代次比对后用例仍全绿：旧响应续体在 awaitUntil 的 advanceUntilIdle 中被排空（headers 即回、body 延迟、body.string() 在测试线程阻塞）并在代次仍相等时应用，随后新结果整体覆盖。用例钉住终态，未钉住丢弃与「不打乱滚动位置」。风险有限（await 取消回调、覆盖路径、loadMore 守卫俱在）。建议改造用例让旧响应续体确定在新结果之后运行（响应门控），或断言旧响应到达后无第二次 items 写入 | TASK-011 |
| IR11A-02 | info | 否 | open | 无引用字符串 3+3 条；IR6-02/03「下次触碰一并处理」未兑现 | 新增 indicator_group_result_gone / original_from_document / search_date_hide_action 零引用；旧三条（review_confirmed/review_unknown/review_patient_required）仍零引用；IR6-03 的 KDoc 仍错位（DocumentReviewScreen.kt:487-490，本批触碰了该文件）。不影响行为。建议下批触碰时一并删除/归位并注明 | TASK-011+TASK-006 遗留 |
| IR11A-03 | minor | 否 | open | refreshInPlace 的 KDoc 与实现不符：注释称「只给错误行」但非空列表不渲染 error | SearchScreen 的 when 只在 items 空时显示 ErrorPanel；items 非空时 state.error 无渲染点（LazyColumn 只有 search_updating 行与 moreError 行）。静默刷新失败无界面反馈。AC-616 只要求不丢位置，验收未违背。建议改注释或在列表顶部补一行错误提示 | TASK-011 |
| IR11A-04 | info | 否 | open | AC-617「失败不显示为没有结果」只有状态级覆盖 | 设备/排练用例未触发搜索失败；`error!=null&&items 空→ErrorPanel` vs 空→search_empty 的 UI 映射无用例行使（组件为全应用共享件，风险低）。evidence note 的表述（「由 SearchViewModelTest 覆盖」）与事实一致。建议下批设备/排练用例加一次注入失败 | TASK-011 |
| IR11A-05 | low | 否 | open | 空态文案与验收引文不一致 | AC-619/620 与切片均写「暂无已确认结果」，实现为「还没有已确认的检查结果，无法按指标查看」（indicators_empty）——语义一致（空态、不提供关注），措辞偏离引文。建议下次触碰文案时对齐或把验收引文视为释义 | TASK-011 |
| IR11A-06 | minor | 否 | open | followIndicator 请求体契约缺口：contract 写 additionalProperties:false，服务端不拒绝多余字段（申报属实） | 独立证实：openapi.json 的 followIndicator 操作无 requestBody 段（grep requestBody 10 处均属其他操作），components.FollowCreate（additionalProperties:false、required name/unit）零引用；生成契约 request=null → validateBody() 直接返回 []；服务端直接读 body.name/body.unit，存在性由 groupPresence 业务校验兜底（name/unit 不符 422），多余/缺型字段不拒绝。**属 TASK-010 范围**（specs/contracts 与 services/api 不在 TASK-011 allowed_paths，本任务不得修）：建议规约修订给 followIndicator 补 requestBody 并重新生成、重取 TASK-010 证据 | TASK-010（转入其台账） |

无 blocking、无 major。AGENTS.md 规则 5 专项核对：未发现为迁就实现而削弱期望的断言；三处 Robolectric/环境让步均写明且真机终态断言保留（§4）；设备用例同一份源码进设备包与 JVM 排练 ✔。

## 8. 波及与遗留

- 五任务重绑：见 reviews/013-android-rebind-t11.md（五任务均 ready；TASK-007/008 的设备换绑附 IR11B-01 说明义务）。
- 遗留现状：IR6-02/03 未按处置语在本批处理（IR11A-02）；IR6T-01 现状不变、不受影响；IR2-19/20 所指 run-device.mjs 的 adb/退出码路径零改动，挂起理由未失效。

## 9. 局限

1. 未做真机/模拟器验收（DEC-022：TASK-012 承担）；排练（Robolectric）通过不等于真机通过——尤其大字号下的列表密度、原件缩放（aspectRatio+fillMaxWidth）与散点标签在真机的实际表现未经设备证据，large-font 排练只覆盖 JVM 层。
2. AC-617 失败分支、AC-618 丢弃分支的覆盖缺口见 IR11A-04/01；变异只覆盖派工要求的四个行为面 + 404 清空，未穷尽全部实现分支。
3. 服务端行为只做了源码级核证（followIndicator requestBody 缺口），未对运行中的服务做动态探针——源码链路（生成器→validateBody）是确定性的。
4. Slice006DeviceTest 只有一个聚合用例（单 @Test 覆盖四个 AC），失败时定位粒度粗（有 [fail] 全栈打印缓解）——记录为观察，不计 finding。

## 10. 结论

TASK-011 实现与三层测试完整、证据与日志一致、五组变异 4 红 1 绿（绿者为测试强度发现）、契约一致性逐项成立、无私造协议面。verdict: **ready**（阻断 0；AC-616~620 保持 specified，设备验收在 TASK-012）。IR11A-01~05 建议随下一批触碰 apps/android 的改动处理；IR11A-06 移交 TASK-010 台账。

## 11. 主代理处置（2026-12-14；修复提交 77cbf5f，代码摘要 fc3376c `c91149a2…` → 77cbf5f `6e844673…`，规约摘要 `650cdfa1…` 不变）

主代理先独立复核：在构建服务器一次性克隆上重放 m1a（`sed -i "116d;108d"`），7/7 仍绿，证实 IR11A-01；`git grep` 证实 6 条字符串零引用，证实 IR11A-02；`SearchScreen` 结果区的 `when` 只有 `items.isEmpty()` 分支渲染 `error`，证实 IR11A-03。随后全部修复：

| 发现 | 处置 | 落点（77cbf5f） |
| --- | --- | --- |
| IR11A-01 | **已修**：`a_stale_response_is_discarded` 改为确定次序——假服务端把旧条件的响应扣住（`holdNextSearch()`），等新结果就位后 `release()`，再留足时间反复推进调度器确认没有任何写入；m1a 重跑变红：`expected:<[2, 3]> but was:<[1]>` | `SearchViewModelTest`（`Pages` 增扣留闩锁） |
| IR11A-02 | **已修**：删除 6 条无引用字符串（含 IR6-02 的 `review_confirmed` / `review_unknown` / `review_patient_required`）；新增 1 条 `search_refresh_failed` 有引用 | `strings.xml` |
| IR11A-03 | **已修**：静默刷新失败时列表顶部给「刷新失败，显示的仍是之前的结果」+ 失败说明 + 重试；`refreshInPlace` 的 KDoc 与实现一致 | `SearchScreen.SearchResults` |
| IR11A-04 | **已修**：结果区抽成不依赖 ViewModel 的 `internal fun SearchResults(...)`；新增 `SearchResultsTest` 6 条（Robolectric 渲染应用自己的 Activity）：失败→失败说明+重试、无空态；无结果→只有空态；首载→查找中；404→失败说明+返回、不带资料；静默刷新失败→列表保留+顶部说明；正常列表→无状态行 | `SearchResultsTest` |
| IR11A-05 | **已修**：`indicators_empty` 改为验收原文「暂无已确认结果」；`Slice006DeviceTest` 增加「没有已确认结果的成员（种子患者01）」步骤：显示该文案、没有关注入口、不出现「我的关注」「全部指标」；夹具新增 `patient.p1` | `strings.xml`、`Slice006DeviceTest`、`run-device.mjs` |
| IR11A-06 | **不在本任务修**（契约与 services/api 不在本任务 allowed_paths）：作为 TASK-010 的遗留发现登记在 tasks.json | `specs/tasks.json`（登记时） |
| IR6-02 | **已随 IR11A-02 兑现**（fixed） | — |
| IR6-03 | **已修**：`CorrectDialog` 与 `Dismissal` 的两段 KDoc 归位 | `DocumentReviewScreen.kt`（仅注释） |
| IR6T-01 | 维持现状（用例内的定位方式，不影响行为） | — |

修复后验证：JVM 全量 app 单元 42 条、0 失败、7 跳过（设备用例无运行器参数）；排练 normal 7/7（含新步骤）。运行证据在 77cbf5f 干净检出上重取（`evidence/task-011-integration.json`：122 通过、无跳过；排练 normal 与 large-font 各 7/7）。第二轮独立审查（修复差异 + 新证据 + 五个旧任务重绑到 `6e844673…`）另见 `reviews/012-android-implementation-2.md`。本记录（所审 fc3376c）保留作追溯，不再挂 tasks.json。
