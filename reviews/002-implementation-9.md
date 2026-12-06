# TASK-002「SLC-001 Android 客户端首切片」第九轮增量（重绑）审查报告

- 审查员：独立审查员（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。只读审查；主仓库未修改任何受跟踪文件，实验只在构建服务器一次性克隆（/home/fhdev/fh-rev-t25，用完即删）完成，全部命令与退出码见 `evidence/task-0025-rebind-t6.log`。
- 审查日期：2026-12-06（+08:00）。
- 本轮性质：TASK-006 改动了两任务共用的 Android 代码范围（apps/android/、tests/android/），TASK-002 原绑 `e408ff3b…` 的证据过期，本报告独立判断「TASK-006 的增量（`bf25f67..3d25be0`，27 文件 +2957/−202）有没有使 TASK-002 的既有结论失效」。不重做 TASK-006 全量审查（`reviews/006-implementation.md` verdict ready，本轮抽查与代码事实相符）。

## 1. 所审 HEAD 与三项摘要

| 项 | 值 | 复核结果 |
| --- | --- | --- |
| 所审 HEAD（证据提交） | `500bc96e6b8c2b1e0c0ce3accbbeac420d2edd2a` | 一致，工作树干净 |
| 代码 HEAD | `3d25be01dfcc18f5d8765cab234a55900fa04b81` | 一致 |
| 增量 | `git diff --stat bf25f67 3d25be0 -- apps/android tests/android` = 27 文件，+2957/−202 | 与声明一致 |
| SPEC `--digest` | `23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416` | 未变（本轮未触碰规约；与 `task-002-review-8.json` 一致） |
| TASKDEF `--task-digest` | `bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d` | 未变 |
| `--code-digest TASK-002` | `6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270` | 本机复算一致（= TASK-005 = TASK-006，三任务同 allowed_paths） |

- 服务端与契约零改动核实：`git diff bf25f67 3d25be0 -- services tests/integration specs/contracts` 空输出——TASK-002 依赖的服务端契约与行为未变。
- 旧绑定确认：`task-002-integration-005.json` 与 `task-002-review-005.json` 的 code_digest 均为 `e408ff3b…`（= bf25f67 基线）。
- 门禁现状：`python3 tools/check_specs.py` 8 FAIL，全部为「TASK-002 / TASK-005 缺当前代码证据」（4+4），与重绑前中间态一致，属预期，不计 finding。
- **一处与审查输入清单的出入**：输入背景所列「core-api/…/{…PatientListController.kt,InputValidation.kt}」两文件在 `git diff --name-status bf25f67 3d25be0` 的实际 27 文件清单中**不存在**——两文件零改动（记 IR9A-01）。以 git 实际输出为准，该出入对 TASK-002 更有利（分页与校验逻辑完全未被动到）。

## 2. 增量归属（第 1 项）

27 个文件：app 侧 12（build.gradle.kts、AppRoot、components、FamilyScreen、Intake、PatientScreen、ui/review/ 4 个新文件、strings.xml、ReviewQueueViewModelTest）、core-api 5（ApiError、DocumentApi、HttpFamilyApi、Model、ReviewModels 新）、tests/android 10（README、HttpFamilyApiTest、ReviewApiTest 新、ReviewIntegrationTest 新、report.webp 新、device/build.gradle.kts、DeviceTestSupport 新、Slice001DeviceTest、Slice002DeviceTest 新、run-device.mjs）。无 `PatientListController.kt`、无 `InputValidation.kt`。提交链 `git log --oneline bf25f67..3d25be0` 共 24 个提交，含合并 `7aef077`（并入 `67e516e` 拦截过滤器修正）与 TASK-006 审查前修补（6964aee/e285eee/b297052/f3fbecd/3d25be0，均已经 006 审查）。

## 3. Slice001DeviceTest 重构比对（第 2 项核心）

重构前（`git show bf25f67:…Slice001DeviceTest.kt`，189 行）与重构后（`Slice001DeviceTest.kt` 38 行框架 + `DeviceTestSupport.kt` 基类）逐断言比对，5 个用例的验收断言**全部原样保留**：

| 用例 | 比对结果 |
| --- | --- |
| `ac003_ac004_list_paging_detail_and_create` | 逐行一致：首屏含种子患者20 / 不含21（页大小 20）、「加载更多」前无「已显示全部」、翻完 25 位到底、「已显示全部 25 位成员」计数 1、三位成员滚动态 assertIsDisplayed、种子患者01 行触控 ≥48dp + 「查看档案」onClickLabel + Role.Button、新建档案/切换家庭触控 ≥48dp、详情（基本资料/档案 ID/出生日期/返回）、创建流程（按钮结果返回前禁用、顶栏标题/称呼、「未填写」、返回后整页刷新等 footer==MORE、新成员不在首屏、逐页加载、26 位到底、新行可见） |
| `ac005_foreign_family_is_not_found_without_leaking_details` | 逐行一致：notFoundText 显示、patientInB 与「乙家患者」不存在、rows==0、无「返回」、「切换家庭」返回连接页 |
| `ac005_random_family_id_is_not_found_exactly_like_a_foreign_one` | 逐行一致：notFoundText、「请求标识：」、rows==0 |
| `ac401_invalid_credential_is_explained_and_can_be_corrected` | 逐行一致：unauthenticatedText、「请求标识：」、LiveRegion、「重试」/「重新连接」触控 ≥48dp、重连带出 apiUrl、Heading 语义、修正凭证后打开家庭 A |
| `ac119_batch_retry_then_delete_and_restore`（属 TASK-005，见 reviews/005-rebind-t6.md） | 流程逐行一致；两处必要适配见第 5 节 |

搬入基类的 helper（preconditions / launchApp / connect / openFamily / allWithText / await / textFields / hasOnClickLabel / hasRole / click / assertTouchTargetAtLeast48dp）与旧内联版本逐行等价，差异三处且**均不改变断言语义**：

1. `await` 超时诊断输出少了旧版的「含出生日期节点数」统计行、`printAll` 增加 textSummary——仅诊断输出。
2. `assertTouchTargetAtLeast48dp` 增加 `runCatching { performScrollTo() }` 前置（Compose 节点边界按可滚动祖先裁剪，滚出视口节点 boundsInRoot 为 0，先滚进再量；不可滚父级失败属正常）与失败诊断输出。**阈值（≥48dp）与量度（touchBoundsInRoot）不变**；旧用例在调用前本来就显式 `scrollListTo`，新版内置滚动只是把该前置收进断言本身，修正的是误报而非放松。
3. `assertTrue` 改 `if(…){ 诊断; fail(…) }`——等价改写。

**变异验证证明基类断言对 TASK-002 用例仍生效**（详见第 5 节）：基类触控阈值变异（48→100dp）后，ac003_ac004 与 ac401 红在基类断言的 fail（调用点 Slice001DeviceTest.kt:124 / :247），无触控断言的 ac005×2 / ac119 保持绿（控制组）；同一 UI 状态下把断言空操作化后 6/6 转绿——红确实归因于该基类断言。

## 4. UI 与 core-api 增量对既有行为的影响

- **成员列表分页（AC-004）**：`PatientListController.kt` 零改动；`FamilyScreen` 的分页列表（items、加载更多 56dp、末尾状态行、moreError 出口）逐行未动，仅在 LazyColumn 最前新增一个 `ReviewQueueRow` item（详见下）。`HttpFamilyApi` 列表请求构造未动（diff 仅 toApiError 409 细分）。
- **详情与创建（AC-003）**：`PatientScreen` 结构未动，仅新增三个带默认值的参数（onOpenDocument/needsRefresh/onConsumedRefresh）并原样传给 IntakePanel；`PatientNewScreen`/`CurrentCreateTest` 4 用例路径未动；`AppRoot` 的 family/patientNew/patient 路由未动（仅新增 review 两条路由与 markPreviousForRefresh 管道）。
- **ReviewQueueRow 对既有断言的影响**：它只渲染在 `else ->`（列表成功态）分支；404/错误态走 ErrorPanel，不渲染列表——ac005 的 `rows().assertCountEquals(0)`、无「返回」、`patientInB` 不存在等断言不受影响。其文字（「待核对资料」/hint）与 ac003_ac004 按文字定位的所有节点（种子患者N、新建档案、切换家庭、加载更多、已显示全部）无重叠；`scrollListTo` 经 hasScrollToIndexAction 定位、不依赖索引值，多出的一个 item 无影响。
- **错误分类（401/404/422/409）**：`ApiError.kt` 既有四类逐字未动；`HttpFamilyApi.toApiError` 的 401/404/422/400 分支逐字未动，409 由二分改 `when(code)` 细分——`IDEMPOTENCY_IN_PROGRESS→InProgress` 原样保留、`else→IdempotencyConflict` 兜底原样保留，新增分支只在 `VERSION_CONFLICT`/`STATE_CONFLICT` 两个新错误码出现时才走（仅 TASK-006 的资料核对 API 会返回，TASK-002 的既有调用路径不可能命中）。`components.kt` errorText 同理仅新增两分支。`Model.kt` 仅给 ErrorBody 加可空 conflict 字段（默认 null，向后兼容）。
- **会话清理（51281f4 修复，TASK-005 与本任务共用）**：`launchApp` 的 `FLAG_ACTIVITY_NEW_TASK or FLAG_ACTIVITY_CLEAR_TASK` 与 preconditions 的 `container.disconnect()` 原样搬入基类。

## 5. 变异验证（第 5 项）与复跑说明

在服务器一次性克隆（@500bc96）上 `run-device.mjs --rehearse --mode normal`，共四次运行（命令与退出码见 `evidence/task-0025-rebind-t6.log`）：

| 运行 | 变异 | 结果 | 红点 |
| --- | --- | --- | --- |
| 基线 | 无 | REHEARSE_EXIT=0，6/6 PASSED，RESULT PASS | 与绑定排练日志一致（运行器在 500bc96 树上正常工作的独立复现） |
| 变异 1（诊断） | 基类 `MIN_TOUCH` 48→100dp；UI 侧 PatientRow `heightIn(min=56)`→`max=24`（布局实测压到 23dp） | REHEARSE_EXIT=4，3 FAILED | 红在基类 `assertTouchTargetAtLeast48dp` fail：ac003_ac004（行，实际 411×48dp）、ac401（「重试」58×56dp）、Slice002（入口行 411×88dp）；ac005×2、ac119 控制组绿 |
| m1b 对照 | 变异 1 保留 + 基类触控断言**空操作化**（提示词字面变异） | REHEARSE_EXIT=0，6/6 PASSED | 无红——同样的 UI 状态，断言生效则红、空操作则绿，归因闭环 |
| m2（TASK-005） | `Intake.kt` 去掉 `prepared` 原件冻结（第一轮审查修复的反向回归） | REHEARSE_EXIT=4，恰好 ac119 FAILED | ComposeTimeoutException 15000ms（重试重新读取已删除 URI → 归档失败），其余 5 用例绿 |

三点说明：

1. **提示词 m1 的方向修正**。提示词设想「断言空操作 → 用例变红」，实际方向相反：空操作只能使断言失效（m1b 全绿）。且产品侧布局变异无法把触控目标压到 48dp 以下——material3 1.4.0 已无 enforcement CompositionLocal（unzip 检查 classes.jar 仅有 `MinimumInteractiveModifier`），布局压到 23dp 后触控边界仍被框架扩展回恰好 48.0dp（变异 1 的 fail 消息实证）。因此「断言生效」的证明采用**阈值变异（红）+ 空操作对照（绿）**组合，两者都已在真实运行中执行，逻辑上完整覆盖提示词意图（证明重构后基类断言对 TASK-002 用例真实执行、阈值真实参与比较、能红）。
2. **顺带发现（IR9A-02）**：M3 对 clickable 组件的触控边界 ≥48dp 兜底是框架级行为，基类触控断言的实际约束力主要作用于显式 `heightIn` 路径（56dp 行）、非 Material 组件与未来回归——不是缺陷，是断言的长期意义边界。
3. **复跑声明**：本轮**未独立复跑** `node tests/android/run-integration.mjs`（72 用例集成层全量运行），采信 `evidence/task-006-review.log` 第 5 节的复跑记录（RUNNER_EXIT=0、72 PASSED、逐用例标题比对一致）——同一代码摘要上该复跑已完成且逐用例核对过，2.7G 磁盘与时限约束下把一次性克隆额度优先用于变异验证；作为补偿，本轮基线排练已在自建克隆上独立复现运行器正常工作。

## 6. 重绑方式核实（第 6 项）

- `evidence/task-006-integration.log`（构建服务器，代码 HEAD 3d25be0，RUNNER_EXIT=0，RESULT PASS）的 72 用例构成：**单元 46**（HttpFamilyApiTest 11 + IdempotentCreateTest 5 + InputValidationTest 8 + PatientListControllerTest 11 + ReviewApiTest 10，5 个结果文件）+ **集成 17**（Slice001IntegrationTest 14 + IntakeIntegrationTest 1 + ReviewIntegrationTest 2，3 个结果文件）+ **应用单元 9**（CurrentCreateTest 4 + ReviewQueueViewModelTest 5，2 个结果文件），日志末行统计与逐用例行一致。
- TASK-002 相关用例 **53 个全部在内且 PASSED**：HttpFamilyApiTest 11、IdempotentCreateTest 5、InputValidationTest 8、PatientListControllerTest 11（单元）、Slice001IntegrationTest 14（集成，AC-003/004/005 逐条）、CurrentCreateTest 4（应用单元）。
- 以同一次运行日志作为两任务 integration 层绑定**成立**：该运行跑的是整个 Android 测试集（run-integration.mjs），两任务全部单元/集成用例均在其中；先例是 51281f4 重绑（`task-002-integration-005.json` 与 `task-005-integration-005.json` 共用同一份 `task-005-merge-check.log`），本轮与先例模式一致；cases 只声明 AC-003/004/005 不变。
- 排练日志作 supporting_logs、不作证据：符合 DEC-022（「JVM/Robolectric 排练与 HTML 模拟不作证据」，Android 功能任务完成门槛 = integration + independent_review）。本轮基线排练属审查自证动作，不进入证据层。

## 7. IR2-19 / IR2-20 的 disposition（第 4 项）

TASK-006 确实触碰了 `tests/android/run-device.mjs`（挂起条件字面已满足），但增量 hunk 只涉及：头注释、`reportWebp`/`patient.a` 夹具参数、排练用例集加 Slice002DeviceTest、`[db]` 终态断言（2→3 会话/资料、版本 1,3,5、observations 4+1）。**`pm path` 的 bare catch 与退出码 6/1 的 RESULT FAIL 输出路径零改动**——两项描述的行为在当前代码中仍未变。

**disposition 建议：维持 open，改挂起到 TASK-007 的设备证据工作**，不在本次重绑中处理。理由：

1. 两项都是运行器日志精度（退出码分类正确：IR2-19 仍以正确的 6 退出、IR2-20 有 ✗ 行与非零退出码），不产生假 PASS，不阻断重绑；
2. 两处缺陷只在**真机/模拟器运行路径**行使（`pm path` 探测 TalkBack APK、EnvironmentError 分支），排练模式根本不走——本环境（无设备）修了无法验证，修复等于把未验证改动写进三任务共用的运行器；
3. 修了就要再动 run-device.mjs → 三任务（002/005/006）刚完成的证据绑定再次作废，成本（三轮重绑 + 复跑）与收益（两条 info 级日志精度）不成比例；
4. `evidence/README.md` 已载明两项「挂起到下次触碰 run-device.mjs，届时在 TASK-007 范围内」——TASK-007/AC-403 模拟器运行会真实行使这两条路径，届时修复可被真实验证。

最小修法（供届时执行）：IR2-19——`pm path` 的 catch 里把 adb 命令的 stderr/退出码带入 `talkbackApk` 探测日志，区分「设备离线」与「包不存在」；IR2-20——在 EnvironmentError 分支（现 :298）与 exitCode=1 的路径补 `RESULT FAIL (N)` 行，与 RESULT PASS 同格式。

## 8. Findings

| id | severity | blocking | status | title | detail | recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| IR9A-01 | info | no | open | 重绑输入清单与实际增量两处出入 | 输入背景所列 `PatientListController.kt`、`InputValidation.kt` 不在实际 27 文件增量中（两文件零改动）。不构成任何结论失效（反而有利），仅记录以免后续轮次按错误清单核对 | 无需动作；后续轮次以 `git diff --name-status` 实际输出为准 |
| IR9A-02 | info | no | open | M3 框架对 clickable 触控边界的 ≥48dp 兜底挤压触控断言的约束空间 | 变异实证：布局压到 23dp 后 touchBoundsInRoot 仍为 48.0dp（material3 1.4.0 无 enforcement CompositionLocal）。基类触控断言对 Material clickable 的「咬人」空间被框架兜底覆盖，主要约束显式 heightIn 路径与非 Material 组件——断言仍真实生效（本轮阈值变异红、空操作对照绿已证），非缺陷 | 备查：未来若引入绕过 Material 的自绘可点击组件，触控断言是唯一防线，勿视为冗余 |

**无 blocking、无 major。** 未发现假 PASS/假证据、规约内部硬矛盾或硬规则违反（AGENTS.md 规则 5 专项核对：重构后 5 用例验收断言逐条与 bf25f67 版本一致，无削弱、无删除、无模拟替换；docTitle 双形态适配见 reviews/005-rebind-t6.md IR5R-01，不属本任务断言）。

## 9. 对 IR2-05/07/11/19/20 五条 open info 的本轮核实意见

| id | 本轮意见 |
| --- | --- |
| IR2-05 | **维持 open（接受为边界）**：`InputValidation.kt` 本轮零改动，本地 `out_of_range` 与服务端 `invalid` 的 reason 差异原样存在 |
| IR2-07 | **维持 open（接受）**：`HttpFamilyApi` 本轮改动仅为 toApiError 的 409 细分，非法 ID 本地快速失败路径（请求前 UUID 校验）未动 |
| IR2-11 | **维持 open（接受）**：本轮绑定日志与独立基线排练均显示三个测试任务逐用例实跑（:test-api:test / :test-api:integrationTest / :app:testDebugUnitTest 无 UP-TO-DATE、逐用例 PASSED 行），编译 UP-TO-DATE 属已知边界，口径未变 |
| IR2-19 | **维持 open，改挂起到 TASK-007**：本轮 run-device.mjs 被触碰但 `pm path` bare catch 路径未动；排练环境无法验证真机路径修复（详见第 7 节） |
| IR2-20 | **维持 open，同 IR2-19**：退出 6/1 不打 `RESULT FAIL` 行的路径未动，挂起 TASK-007 |

## 10. 结论

TASK-002 的既有验收断言在 TASK-006 增量后**全部原样保留**（静态逐行比对 + 动态变异证明断言仍咬人）；既有错误分类、分页控制、创建幂等与会话清理路径未被触及（服务端与契约亦零改动）；重绑方式成立（72 用例运行含本任务全部 53 个单元/集成用例，共用绑定有 51281f4 先例，排练仅作 supporting 符合 DEC-022）；两条 open info 维持、两条按建议移交 TASK-007；无阻断项。

verdict: TASK-002 = ready
