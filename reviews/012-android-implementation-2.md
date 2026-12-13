# TASK-011 第二轮独立审查（修复差异 77cbf5f + 五任务重绑增量）

- 所审提交：代码 **77cbf5f**（修复提交，`git diff fc3376c 77cbf5f` = 11 个文件：apps/android 3 + tests/android 3 + evidence/task-011-* 4，其中 7 个为代码/测试文件）；证据提交 **e4063b5**（主仓 HEAD，工作区干净：在 77cbf5f 重取的运行证据 + 第一轮审查与 reviews/013 登记，无代码改动）。
- 审查日期：2026-12-14（+08:00）。审查员：独立审查子代理（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。
- 操作日志：evidence/task-011-review-2.log（全部命令与关键输出、变异补丁与还原证明、服务器清理证据）。
- 性质：对 reviews/012-android-implementation.md §11 处置表的独立复核（读代码与测试、不信摘要），并在构建服务器实跑变异验证；同时按 reviews/013 的口径核对 77cbf5f 增量对五个 done 任务（TASK-002/005/006/007/008）已验收面的波及。

## 结论先行

- **A（修复差异 77cbf5f）verdict: ready**，阻断 **0**，非阻断 **2**（IR11C-01 info、IR11C-02 info，均 open 备查）。IR11A-01~05 处置全部名副其实（**fixed**，其中 IR11A-01/03/04/05 由本轮 4 组变异独立证实测试强度），IR11A-06 维持 open 移交 TASK-010。
- **B（重绑增量）**：TASK-002 **ready**；TASK-005 **ready**；TASK-006 **ready**；TASK-007 **ready**（附 IR11B-01 说明义务，随摘要换绑到 6e844673… 继续成立）；TASK-008 **ready**（同上）。77cbf5f 增量未使 reviews/013 的任何结论失效。
- AC-616~620 保持 specified；设备验收（AC-405）仍由 TASK-012 承担（DEC-022）。

## 1. 摘要与门禁（/tmp/fh-review-t11b @ 77cbf5f 实算，克隆已删）

| 项 | 复算值 | 与证据 JSON 比对 |
| --- | --- | --- |
| SPEC `--digest` | `650cdfa116b236fa88104dfa1f1655bde58718f44e452ca4bc8086fbbbea8aed` | = task-011-integration.json spec_digest ✔（与第一轮一致，规约未变） |
| CODE `--code-digest TASK-011` | `6e84467312b9e3c44b8fa2fb4309943dd9fa0dddaa5b82a1605d5c57e340c17c` | = task-011-integration.json code_digest ✔ |
| CODE `--code-digest TASK-002` | `6e84467312b9e3c44b8fa2fb4309943dd9fa0dddaa5b82a1605d5c57e340c17c` | 与 TASK-011 同范围同值 ✔（五任务同值，reviews/013 已核，本轮复核 TASK-002 抽样） |

门禁现状（77cbf5f/e4063b5）：`check_specs.py` exit=1，20 条 FAIL **全部**为五个 done 任务「缺当前代码证据」各 4 行，无规约过期类——重绑未做的预期中间态，登记由主代理执行（本审查不改 specs/tasks.json）。工作区：克隆 0 改动；主仓审查结束 `git status --short` 仅新增本审查 3 个交付文件。

## 2. 逐条处置核对表（reviews/012 §11，逐条读代码与测试）

| 处置项 | 声称 | 独立核对结果 |
| --- | --- | --- |
| IR11A-01 | 扣留闩锁确定次序；m1a 重跑变红 | **属实**。用例序列：holdNextSearch()→update(旧)→awaitUntil(queries==2 && held)→update(新)→awaitLoaded(2)→release()→awaitUntil(released)→20×(sleep25+advanceUntilIdle)→断言 [2,3]/query/loading/error==null。旧响应字节在 release 前不可能送达（假服务端线程阻塞在闩锁），新结果就位后才放行——不存在「旧响应未到达就断言」的窗口；绿路径还叠加协程取消（invokeOnCancellation→call.cancel()）与代次守卫双重保护。**本轮独立重放 m1 实测变红**：`expected:<[2, 3]> but was:<[1]>`（SearchViewModelTest.kt:208，断言失败而非超时/编译错）→ **fixed** |
| IR11A-02 | 删 6 条零引用字符串，新增 search_refresh_failed 有引用 | **属实**。对 apps/android 与 tests/android 全量 grep：6 个名字（review_confirmed/review_unknown/review_patient_required/search_date_hide_action/original_from_document/indicator_group_result_gone）的 `R.string.*` 引用与裸名提及均 0；search_refresh_failed 有定义且被 SearchScreen.kt:230 与 SearchResultsTest 引用。IR6-02 兑现 → **fixed** |
| IR11A-03 | 静默刷新失败保留列表 + 顶部说明 + 重试；KDoc 一致 | **属实**。SearchScreen.kt:229-233：列表非空且 error!=null 时顶部 item 渲染 StatusLine(search_refresh_failed, error 色)+ErrorPanel(重试)；refreshInPlace KDoc（SearchViewModel.kt:100-103）与实现一致。顶部行被 a_failed_silent_refresh… 钉住，m3 变异实测变红 → **fixed**（顶部行「重试」的失败语义见 IR11C-01） |
| IR11A-04 | SearchResultsTest 6 条渲染界面分支 | **属实**。结果区抽成不依赖 ViewModel 的 internal SearchResults（state+回调）；6 条用例在 Robolectric 上 ActivityScenario.launch(MainActivity) 后 setContent 以给定状态渲染（替换连接页组合，断言前规则自动 idle 同步——本轮基线 6/6 绿实证可靠）。断言全部为互斥文案的 substring=false 精确计数（unavailable/search_empty/loading/refresh_failed/updating/结尾行/标题互不为子串；按钮自成合并边界），无合并语义/子串误判面。m2 变异（失败空列表分支改渲染 search_empty）实测恰红两条失败用例 → **fixed** |
| IR11A-05 | indicators_empty=「暂无已确认结果」+ 设备用例新步骤 + patient.p1 夹具 | **属实**。strings.xml:231=验收原文；Slice006DeviceTest.kt:383-398：patient("p1")（run-device.mjs:276 夹具 patient.p1=P.patientIds[0]）→API 前置断言 listIndicators 空→指标页 await+assertIsDisplayed 验收引文（字面）→关注入口 0、「我的关注」「全部指标」均 0；等待全部为 await/waitForIdle（无 settled 类误用）。m4 变异（文案改字）实测排练恰红在 Slice006 新步骤（语义树含变异文案、验收引文 0 处），Slice001/Slice002 仍全绿 → **fixed** |
| IR11A-06 | 不在本任务修，移交 TASK-010 | **属实**。diff 无 specs/contracts、services/api 文件；本轮时点 tasks.json 尚未登记（登记由主代理做）→ **维持 open** |
| IR6-02 | 随 IR11A-02 兑现 | **属实**（三条旧字符串已删、零残留）→ **fixed** |
| IR6-03 | KDoc 归位 | **属实**。DocumentReviewScreen.kt 仅两段 KDoc 换位（diff 逐行核对 +6/−6 全在注释）：「更正数值…」现紧贴 CorrectDialog，「待确认的驳回…」紧贴 Dismissal，代码零改动 → **fixed** |
| IR6T-01 | 维持现状 | 不受影响（Slice002 用例源零改动、排练全绿） |

## 3. 变异验证（服务器一次性克隆 /home/fhdev/fh-rev-t11b @ 77cbf5f；补丁未入库，每组用后 `git checkout -- .` 还原并在日志证明 status 干净）

| # | 变异内容（补丁） | 命令 | 结果 | 判定 |
| --- | --- | --- | --- | --- |
| 基线 | 未变异（反向核对） | `./gradlew :app:testDebugUnitTest --tests "app.familyhealth.android.ui.search.*"` | **13/13 PASSED**（SearchResultsTest 6 + SearchViewModelTest 7），BUILD SUCCESSFUL | ✔ 全绿 |
| m1 | SearchViewModel.kt `sed -i "116d;108d"`（删 `job?.cancel()` 与 `if (started != generation) return@launch`） | `:app:testDebugUnitTest --tests "…SearchViewModelTest.a_stale_response_is_discarded"` | **FAILED**：`java.lang.AssertionError: expected:<[2, 3]> but was:<[1]>`（SearchViewModelTest.kt:208），BUILD FAILED in 21s | ✔ 红在预言处（断言失败，非超时/编译错） |
| m2 | SearchScreen.kt：`error != null && items.isEmpty()` 分支的 ErrorPanel{…} 整段替换为渲染 search_empty 的 StatusLine（python 整段替换，assert 模式唯一命中） | `:app:testDebugUnitTest --tests "…SearchResultsTest"` | **FAILED×2**：a_failed_request_is_not_shown_as_no_result、not_found_offers_going_back_without_any_document（其余 4 条绿），BUILD FAILED in 36s | ✔ 红在预言处 |
| m3 | SearchScreen.kt：删除列表顶部 `error != null -> Column{ StatusLine(search_refresh_failed…); ErrorPanel… }` 分支 | `:app:testDebugUnitTest --tests "…SearchResultsTest.a_failed_silent_refresh_keeps_the_list_and_explains_on_top"` | **FAILED**：assert-count 失败（search_refresh_failed 计数 0），BUILD FAILED in 34s | ✔ 红在预言处 |
| m4 | strings.xml：indicators_empty「暂无已确认结果」→「没有任何可看的指标」 | `node tests/android/run-device.mjs --rehearse --mode normal` | **FAILED**：Slice001 5 + Slice002 1 全绿，Slice006DeviceTest FAILED 于 `[await] 等待 15000ms 仍未满足`（新步骤字面断言；卡住屏幕语义树含变异文案 1 处、验收引文 0 处），RESULT FAIL | ✔ 红在预言处 |

每变异还原后 `git status --short` 为空（日志逐组记录 RESTORED_CLEAN）；运行前清理遗留 Gradle 守护进程；未并行开多个 gradle。4 组变异 + 基线覆盖了本轮修复的全部四个新行为面，且 m1 复现了第一轮 IR11A-01 的「全绿」变异并在新用例下变红——处置表「m1a 重跑变红」的声称经独立重放成立。

## 4. 证据日志核对（evidence/task-011-integration.json 与三份日志逐项）

- 三份日志 `git: 77cbf5fa…（工作区干净）` ✔；集成日志 `db: server_encoding=UTF8` ✔
- `[junit]` 三行：68/19/35 个用例、失败 0、跳过 0 ✔；`[db] 写入增量 {"patients":7,"families":1,"memberships":1}` 与期望一致 ✔；`RESULT PASS` ✔
- PASSED 总数 122（FAILED 0）：分套件计数 HttpFamilyApi 11 + IdempotentCreate 5 + InputValidation 8 + PatientListController 12 + ReviewApi 10 + SearchApi 12 + IndicatorApi 10（=68）+ Slice001Integration 14 + IntakeIntegration 1 + ReviewIntegration 2 + SearchIntegration 2（=19）+ CurrentCreate 4 + ReviewQueueViewModel 5 + SearchViewModel 7 + IndicatorViewModel 8 + OriginalScreen 5 + SearchResults 6（=35）逐项相符 ✔
- 排练 normal 与 large-font 各 7 PASSED / 0 FAILED、RESULT PASS、写入增量一致、用例名单逐条一致 ✔
- JSON 字段：spec_digest/code_digest/cases（AC-616~620）/command（3 条）/exit_code=0/output_path/supporting_logs（两份排练）/timestamp（2026-12-14T04:50:17+08:00，晚于日志内 04:48:29 的运行开始，自洽）/environment（122=68+19+35 口径）全部相符 ✔

## 5. 重绑增量分析（B：77cbf5f 对五任务已验收面的波及）

### 5.1 逐文件波及（fc3376c..77cbf5f 的 7 个代码/测试文件）

| 文件 | 改动 | 对五任务已验收面的波及 |
| --- | --- | --- |
| DocumentReviewScreen.kt | 仅两段 KDoc 换位 | **零**（TASK-006/008 的核对页/更正数值对话框行为不变） |
| strings.xml | 删 6 条 / 增 1 条 / 改 1 条 | **零**：删的 6 条在 fc3376c 上即零引用（IR11A-02），删除不改任何运行路径；增/改的两条只被 SLC-006 界面引用 |
| SearchScreen.kt | SearchResults 抽取 + 顶部错误行 | **零**：SLC-006 新文件，五任务验收面无此文件 |
| SearchViewModelTest.kt / SearchResultsTest.kt | TASK-011 测试 | **零**：不在五任务用例集 |
| Slice006DeviceTest.kt | +17 行（空成员步骤） | **零**：旧排练子集（Slice001 5 + Slice002 1）不变且在新代码 PASSED |
| run-device.mjs | 夹具表 +`'patient.p1'` 一行 | **零**：旧设备用例不读该参数；[db] 终态断言/adb/pm-path/退出码路径本轮零改动（IR2-19/20 挂起理由未失效） |
| （设备用例源 Slice001/Slice002/DeviceTestSupport） | `git diff --stat 7e6fc4c 77cbf5f` → **空** | 自 TASK-011 实现前至修复后逐字节相同 ✔ |

### 5.2 用例超集核对（机械比对，comm）

- 旧 72（task-006-integration.log，五任务现行绑定）⊂ 新 122（task-011-integration.log，77cbf5f 干净检出）：`comm -23` 为空（零消失、零改名），新增恰 50（SearchApi 12 + IndicatorApi 10 + SearchIntegration 2 + SearchViewModel 7 + IndicatorViewModel 8 + OriginalScreen 5 + SearchResults 6）。
- TASK-002 子集 54（HttpFamilyApi 11 + IdempotentCreate 5 + InputValidation 8 + PatientListController 12 + Slice001Integration 14 + CurrentCreate 4）、TASK-005 锚点（IntakeIntegration 1、ac119∈Slice001 14、ReviewQueueViewModel 5）、TASK-006 锚点（ReviewIntegration 2）全部在 122 运行中 PASSED。
- 排练超集：旧 6 例 ⊂ 新 7 例（两模式各恰新增 Slice006 1 例），旧 6 例在新代码两模式 PASSED。

### 5.3 每任务结论

- **TASK-002（AC-003/004/005）ready**：54 个既有用例在 77cbf5f 的 122 运行中全绿；本批增量不触碰 Intake.kt/HttpFamilyApi.kt/ReviewQueueViewModel；open 项（IR2-05/07/11、IR9A-01/02、IR10A-01/02、挂起的 IR2-19/20）不受影响（run-device.mjs 本轮只加夹具参数一行，adb/pm-path/退出码路径依旧零改动）。
- **TASK-005（AC-107/114/119）ready**：Intake.kt 零触碰；验收锚点在 122 运行 PASSED；本批对 DocumentReviewScreen 只动注释。
- **TASK-006（AC-102/110/120）ready**：核对页行为零变化（注释换位）；ReviewIntegrationTest 2 例与 Slice002 排练在新代码全绿；其遗留 IR6-02/IR6-03 已在本批兑现（见 §2），IR6T-01 不受影响。
- **TASK-007（AC-403）ready**：设备用例源零改动（7e6fc4c..77cbf5f 空 diff）；同源排练在 77cbf5f 两模式 7/7；换绑到 6e844673… 仍为管理性重绑——**设备运行记录未变、未重跑**，note 义务（IR11B-01）随摘要换绑逐字延续。
- **TASK-008（AC-404）ready**：同上；更正数值/旧版本日期对话框路径只动注释，Slice002 排练全绿实证。

登记建议（主代理执行）：三份 integration 记录换绑 code_digest→6e844673…、output_path→task-011-integration.log、supporting_logs→两份排练日志（沿用 reviews/013 §登记清单，digest 值更新）；两份 device 记录只换 code_digest、运行记录不动、note 逐字写明「设备运行记录未变、未重跑」；换绑后门禁应归零。

## 6. 发现清单

### 6.1 本轮新发现（IR11C-xx）

| ID | severity | blocking | status | 标题 | 要点与建议 |
| --- | --- | --- | --- | --- | --- |
| IR11C-01 | info | 否 | open | 顶部错误行的「重试」用 keepItemsOnError=false：重试再次失败会清掉保留的列表 | onRetry 绑 vm.retry()（keepItemsOnError=false），第一次静默刷新失败的保留承诺（AC-616）不受影响，但用户点重试且再次失败时界面转整页错误面板——与「显示的仍是之前的结果」的预期有出入，属可辩护的显式重试语义。建议下批触碰时定夺（顶部行改走 keep 或文案注明） |
| IR11C-02 | info | 否 | open | a_stale_response_is_discarded 的扣留闩锁在失败路径上可能悬挂 tearDown | Pages.dispatch 的 latch.await() 无超时；用例在 hold 与 release 之间失败时闩锁永不放行，server.shutdown() 可能挂起至 Gradle 超时兜底。只影响已红用例的诊断（m1 下 21s 正常失败，未触发），绿路径确定性不受影响。建议 await(10, SECONDS) 或 @After 兜底 release |

无 blocking、无 major；两条均为 info/open 备查。AGENTS.md 规则 5 专项核对：本轮修复全部朝「加严测试」方向（用例重构 + 新增 7 条 + 设备新步骤），未发现削弱期望；变异补丁未入库、逐组还原留痕。

### 6.2 IR11A-01~06 当前状态

| ID | 第一轮状态 | 当前状态 | 依据 |
| --- | --- | --- | --- |
| IR11A-01 | open | **fixed** | 处置表声称与代码一致（§2）；本轮独立重放 m1 实测变红（expected:<[2, 3]> but was:<[1]>），基线全绿 |
| IR11A-02 | open | **fixed** | 6 条字符串全仓零残留、search_refresh_failed 有引用（grep 实测）；IR6-02 兑现 |
| IR11A-03 | open | **fixed** | 顶部错误行存在且被测试钉住（m3 红）；KDoc 与实现一致 |
| IR11A-04 | open | **fixed** | SearchResultsTest 6 条行使全部界面分支（m2 红、基线绿）；断言无合并/子串误判面 |
| IR11A-05 | open | **fixed** | 文案=验收原文；设备新步骤按字面钉住（m4 红，恰在 Slice006）；patient.p1 夹具就位 |
| IR11A-06 | open | **open**（移交 TASK-010） | allowed_paths 外未触碰；tasks.json 登记由主代理执行，不阻断本轮 |

## 7. 局限

1. 未做真机/模拟器运行（DEC-022：TASK-012 承担 AC-405）；本轮排练为 JVM 层，m4 的红与恢复只证明用例强度，不构成设备证据。
2. 变异覆盖本轮修复的四个新行为面 + 基线反向核对，未穷尽 SearchResults 全部分支组合（如 moreError 与顶部错误行并存时的渲染次序无专用用例——现有 moreError 行为与第一轮一致，未发现缺陷，仅记录覆盖边界）。
3. B 部分对 TASK-007/008 的判定依赖三件经核实的事实（设备用例源零改动、同源排练全绿、共享面改动注释级），不是设备层在新代码上的重新执行；设备归档内容本轮未逐字节复读（沿 reviews/013 局限 4）。
4. 摘要与门禁在 Linux x86-64 一次性克隆实算；代码清单排除项以 specs/snapshot-inputs.json 现值为准。

## 8. 结论

TASK-011 的第一轮发现处置全部兑现且经独立重验（4 组变异 + 基线全部落在预言处）；重取的运行证据与日志逐项相符；77cbf5f 增量对五个 done 任务无波及，reviews/013 的五个 ready 结论维持。**A 部分 verdict: ready（阻断 0、非阻断 2：IR11C-01/02）；B 部分五任务均 ready（阻断 0）。** 后续动作归主代理：五任务与 TASK-011 证据登记、TASK-010 台账记 IR11A-06、门禁应归零；IR11C-01/02 留待下批触碰相应文件的改动处理。
