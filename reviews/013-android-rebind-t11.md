# TASK-011 后 Android 与设备侧五任务（TASK-002/005/006/007/008）重绑独立审查

- 所审提交：**b2aaa09**（主仓 master HEAD，工作区干净）；代码提交 **fc3376c**（TASK-011 实现）。
- 审查日期：2026-12-14（+08:00）。审查员：独立审查子代理（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。
- 操作日志：evidence/task-0025678-rebind-t11.log（命令与关键输出；摘要在本机一次性克隆 /tmp/fh-rebind-t11 @ b2aaa09 实算，克隆审查结束已删）。
- 性质：与 CHG-010 重绑（reviews/010-android-rebind.md，当时代码摘要未变）不同，**本轮代码摘要真实变化**——TASK-011 的实现提交改动了两边共用的 allowed_paths（apps/android/、tests/android/），五个 done 任务的代码摘要自 6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270 变为 c91149a21f9ec1db3516331160bab79a81b1b06e3056384edd4978475e9b83ef（六任务同范围同值，实算核对一致）。本轮独立判断「TASK-011 的增量（7e6fc4c..fc3376c，allowed_paths 内 26 个文件，+3949/−22；另有 specs/tasks.json 一处 TASK-011 状态 planned→in_progress 的实现登记）有没有使五个任务的既有证据与审查结论失效」，并核实主代理建议的重绑方式。

## 结论先行

- TASK-002 `verdict: ready`
- TASK-005 `verdict: ready`
- TASK-006 `verdict: ready`
- TASK-007 `verdict: ready`（重绑附带说明义务，见 IR11B-01）
- TASK-008 `verdict: ready`（同 IR11B-01）
- 阻断项数：**0**；非阻断项数：**2**（IR11B-01 low、IR11B-02 info）。

判定依据（对五个任务共同成立，逐项核实见下）：

1. **同一份干净检出运行覆盖五任务全部既有用例**：TASK-011 的取证运行（evidence/task-011-integration.log，fc3376c 干净检出，RUNNER_EXIT=0，116 通过无跳过）与五任务现行绑定的 72 用例运行（evidence/task-006-integration.log）逐用例标题比对：**旧 72 例全部在列且 PASSED，零消失、零改名，新增恰为 44 个**（SearchApiTest 12 + IndicatorApiTest 10 + SearchIntegrationTest 2 + SearchViewModelTest 7 + IndicatorViewModelTest 8 + OriginalScreenTest 5）。逐用例集包含关系成立，是「同一次运行作为多任务 integration 层绑定」的机械证明（先例：task-002-integration-t6.json / task-005-integration-t6.json 共用 task-006-integration.log，reviews/005-rebind-t6.md §6）。
2. **排练（JVM，supporting 性质）同样覆盖旧设备用例**：task-011-rehearsal-normal/large-font.log 各 7 例（Slice001 5 + Slice002 1 + Slice006 1），两模式用例名单逐条一致，旧排练（t6 时代 6 例）中的 Slice001/Slice002 全部在列且 PASSED——TASK-007/008 承担的 AC-403/404 用例（Slice001/Slice002 源码）在新代码上经同一份源码 rehearsed 通过。设备用例源文件（Slice001DeviceTest.kt、Slice002DeviceTest.kt、DeviceTestSupport.kt）在 7e6fc4c..fc3376c **零改动**（git diff 空输出）。
3. **共享文件改动全部为追加式或等价搬移**：旧屏幕与共享层（AppRoot +124/−0、FamilyScreen +12/−4、PatientScreen +9/−0、DocumentReviewScreen +16/−3、strings.xml 纯新增 SLC-006 段、DocumentApi.kt、InputValidation.kt）的删除行逐一核对为：ReviewQueueRow 参数化改名为 EntryRow（外观与触控尺寸不变、原入口行为不变）、ReviewBody 增加 onOpenOriginal 参数、ChoiceDialog private→internal（可见性放宽）、listDocuments 私有方法加 keyword 参数（既有调用方传 null、校验逻辑逐行未动）。TASK-002/005/006 依赖的行为（创建状态可观察、会话清理、重试冻结、回收站、在途旧响应失效、核对页冲突刷新）的相关代码**零触碰**：Intake.kt、HttpFamilyApi.kt、ReviewModels.kt、ReviewQueueViewModel、Slice001/Slice002 用例与 DeviceTestSupport 均不在本批 diff。
4. **运行器改动不触及既有证据的语义**：run-device.mjs 只改 [db] 终态断言（3→6 会话/资料、版本 1,1,2,2,3,5、confirmed 8）与排练用例清单/夹具参数（新增 reportPdf、patient.p2、Slice006 排练项）；adb/pm-path 与退出码分类路径零改动（grep 计数 0）。run-integration.mjs 的 UTF-8 初始化（见第一部分报告 §6）使嵌入库编码从旧运行的 SQL_ASCII 变为 UTF8——这是**当前**运行器的正确行为；116 例中含五任务全部旧用例且全绿，即旧用例在 UTF8 库上的回归证据。
5. **门禁现状与重绑意图一致**：b2aaa09 上 `check_specs.py` exit=1，20 条 FAIL 全部为五个 done 任务「缺当前代码证据」（每任务 4 行，含 IR10A-01 记录的 done 分支重复校验翻倍），**无规约过期类 FAIL**——正是「代码摘要已变、integration 记录待重绑」的中间态；主代理按本报告换绑 code_digest 后应归零。

## 逐项核实

### 1. 三项摘要（/tmp/fh-rebind-t11 @ b2aaa09 实算）

| 项 | 值 | 结果 |
| --- | --- | --- |
| 规约摘要 `--digest` | `650cdfa116b236fa88104dfa1f1655bde58718f44e452ca4bc8086fbbbea8aed` | 与五任务现行全部 10 份记录一致，未变 |
| 任务定义摘要 `--task-digest` | `21d9cda9bd14228c21f215298ca446ca32b2adbe3c9e7143144c6205a59db0e8` | 与 CHG-010 以来一致（fc3376c 只改 TASK-011 status） |
| 代码摘要 `--code-digest` TASK-002/005/006/007/008（与 TASK-011 同范围） | `c91149a21f9ec1db3516331160bab79a81b1b06e3056384edd4978475e9b83ed` | 全部一致；旧值 6fa53977… 不再匹配（门禁 FAIL 的根源） |

工作区：克隆 `git status` 0 改动；主仓全程只读，审查结束 `git status --short` 只有本审查新建的 4 个文件。

### 2. 增量归属与五任务的交叠（7e6fc4c..fc3376c）

allowed_paths 内 26 个文件按对五任务行为面的影响分三类：

- **新文件（不触旧行为）**：SearchScreen/SearchViewModel/IndicatorsScreen/IndicatorViewModels/OriginalScreen 及其测试、SearchModels.kt、Slice006DeviceTest、SearchApiTest/IndicatorApiTest/SearchIntegrationTest、report-2p.pdf、dot-3x2.png——全是 SLC-006 新增，旧用例不引用。
- **追加式修改**：AppRoot（新路由与页面接线）、FamilyScreen（新增全家搜索入口行；ReviewQueueRow→EntryRow 等价参数化）、PatientScreen（新增查报告/指标两按钮）、DocumentReviewScreen（新增原件列表区；ReviewBody 传参；ChoiceDialog 放宽为 internal）、strings.xml（纯新增 SLC-006 段）、DocumentApi.kt（新增 search/getOriginalContent/指标/关注方法；listDocuments 加 keyword 参数）、InputValidation.kt（新增 search/dateFromAfterTo）、build.gradle.kts（测试日志 exceptionFormat=FULL，纯可观测性）。
- **运行器**：run-device.mjs（[db] 断言与排练清单/夹具）、run-integration.mjs（UTF-8 初始化与夹具）——影响的是运行环境与终态断言，不改变任何既有用例的断言。

范围外改动：specs/tasks.json（TASK-011 planned→in_progress，实现登记语义）1 处；services/、tests/integration、其余 specs/ 零改动——五任务依赖的服务端契约与行为未变。

### 3. 同一次运行的回归证据（TASK-002/005/006）

- 用例集包含：旧 72 ⊂ 新 116（§结论先行 1）。TASK-002 的 54 个既有用例（HttpFamilyApiTest 11、IdempotentCreateTest 5、InputValidationTest 8、PatientListControllerTest 12、Slice001IntegrationTest 14、CurrentCreateTest 4）、TASK-005 的验收锚点（IntakeIntegrationTest、Slice001 ac119、ReviewQueueViewModelTest 5）、TASK-006 的锚点（ReviewIntegrationTest 2、Slice002 排练）全部在列且 PASSED。
- 勘误：现行 task-002-integration-t6.json 的 note 把 PatientListControllerTest 记为 11 例、合计「53 个」；两份日志实际均为 12 例（TASK-002 子集实为 54）——历史 note 数字笔误，不影响 superset 结论，登记本轮重绑时可在该记录溯源段顺带更正（IR11B-02）。
- 结论：TASK-002/005/006 的 integration 层绑到这次 116 用例运行**成立**（模式与 t6 先例一致）；建议主代理更新三份记录（task-002-integration-t6.json、task-005-integration-t6.json、task-006-integration.json）的 code_digest→c91149a2…、output_path→evidence/task-011-integration.log、supporting_logs→task-011-rehearsal-*.log、environment/timestamp→本次运行值，note 追加溯源段（沿用「T6 重绑」段落形态），cases 不变。

### 4. 设备证据（TASK-007/008）

device 记录（task-007-device.json / task-008-device.json）的运行于 2026-12-09 在用户 VPS 模拟器上完成，当时代码 6fa53977…。本批增量后该摘要过期，而设备运行不能在本机重取（DEC-023/025：由用户在 VPS 触发）。按派工口径「只换摘要并写明设备运行记录未变、未重跑」，审查核实：

- 设备用例源（Slice001/Slice002/DeviceTestSupport）零改动 → 设备上执行的断言集合与 2026-12-09 运行时相同；
- 同一份用例源在 fc3376c 上以 JVM 排练跑过（normal 与 large-font 各 7/7，含 Slice001 5 例 + Slice002 1 例全绿）——排练不是设备证据（DEC-022），但它是「同一断言集合在新代码上仍成立」的 JVM 层证据；
- 触及 AC-403/404 画面的共享改动为追加式（§2），rehearsal 全绿佐证未破坏既有断言。

**语义边界（IR11B-01）**：换绑后的 device 记录 code_digest 指向 c91149a2…，但产生运行记录的字节是 6fa53977… 的构建——这一换绑是**管理性重绑**（运行记录本身未变、未重跑，note 必须如实写明），其行为支撑是「测试源零改动 + 排练在新代码全绿 + 共享改动追加式」，不等于设备层在新代码上重新验收。真正的设备层复验应在用户下次在 VPS 触发设备运行时（自然时点是 TASK-012 的 AC-405 批次）顺带执行。在此口径下 TASK-007/008 判 ready。

## 每任务结论

- **TASK-002（AC-003/004/005，SLC-001）**：ready。54 个既有用例对应部分在 116 运行中全绿；共享层追加式；open 项 IR2-05/07/11（接受为边界）、IR9A-01/02、IR10A-01/02 不受本批影响（IR2-19/20 挂起项：run-device.mjs 被触碰，但其 adb/pm-path/退出码路径零改动，挂起理由未失效，仍待真实设备异常场景）。done 状态与门槛不变。
- **TASK-005（AC-107/114/119，SLC-002 收纳）**：ready。Intake.kt 零触碰（重试冻结、HEIC、回收站原样）；验收锚点 IntakeIntegrationTest 与 ac119 在 116 运行中 PASSED；IR5R-01/02（info，标题 marker 时序）所依赖的归档后自动识别行为未动。
- **TASK-006（AC-102/110/120，SLC-002 核对）**：ready。核对页新增的仅是原件列表区（AC-616/619 的入口，不改核对动作语义）；ReviewIntegrationTest 2 例与 Slice002 排练在新代码全绿；IR6-02/IR6-03/IR6T-01 三条 open 项现状：旧三条字符串仍零引用、KDoc 仍错位（本批触碰了该文件但未处置，按其处置语「下次触碰一并处理」**应在本批处理而未处理**——归入第一部分 IR11A-02 一并记）、Slice002DeviceTest 未触碰。IR6T-01 的固定索引不受新增「查看原件」按钮影响（按文本过滤不同名，且排练全绿实证）。
- **TASK-007（AC-403）**：ready（附 IR11B-01 的说明义务）。AC-403 原文与 DEC-023~025 口径未动；设备用例源零改动；换绑为管理性重绑，note 须写明「设备运行记录未变、未重跑」。
- **TASK-008（AC-404）**：ready（同上）。AC-404 原文未动；核对页新增原件区不改变更正数值/旧版本日期对话框语义，Slice002 排练在新代码全绿实证。

## 发现清单

| ID | severity | blocking | 位置 | 问题 | 最小修法 |
| --- | --- | --- | --- | --- | --- |
| IR11B-01 | low | 否 | evidence/task-007-device.json、task-008-device.json（重绑后） | 换绑后的 code_digest（c91149a2…）与产生运行记录的构建（6fa53977…）不同：运行记录本身未变、未重跑。管理性重绑的行为支撑是「设备用例源零改动 + 同源排练在新代码 7/7 全绿 + 共享改动追加式」，不构成设备层在新代码上的重新验收 | 换绑 note 逐字写明「设备运行记录未变、未重跑；管理性重绑，行为支撑见 reviews/013 §4」；用户下次在 VPS 触发设备运行（自然时点 TASK-012/AC-405 批次）时对 Slice001/Slice002 顺带复验并按新摘要登记 |
| IR11B-02 | info | 否 | evidence/task-002-integration-t6.json note | 「PatientListControllerTest 11、共 53 个」与两份运行日志的实际 12 例不符（TASK-002 子集实为 54）；历史 note 数字笔误 | 主代理本轮换绑该记录时在溯源段顺带写明正确计数（纯 note 字段） |

## 重绑登记清单（建议主代理执行，本审查未改动任何记录）

1. task-002-integration-t6.json、task-005-integration-t6.json、task-006-integration.json：code_digest→c91149a2…；output_path→evidence/task-011-integration.log；supporting_logs→[task-011-rehearsal-normal.log, task-011-rehearsal-large-font.log]；environment/timestamp→本次 116 用例运行的值；note 追加 t11 重绑溯源段（并按 IR11B-02 更正计数）。
2. task-007-device.json、task-008-device.json：code_digest→c91149a2…；绑定日志、timestamp、supporting_logs（设备归档）**不变**；note 追加按 IR11B-01 口径的溯源段。
3. tasks.json 五任务 note 各追加一句重绑登记；门禁应归零（FAIL 全为五任务「缺当前代码证据」，换绑后消失）。
4. 既有审查记录（task-002-review-11.json、task-005-review-chg010.json、task-006-review-3.json、task-007-review-chg010.json、task-008-review-chg010.json）绑旧摘要，仅作追溯；本报告（reviews/013）为当前有效审查。

## 局限

1. 未重建、未重跑任何 Android / 设备测试。TASK-002/005/006 的回归判定依赖本次 116 用例运行与逐用例集比对（机械成立）；TASK-007/008 的行为判定依赖「设备用例源零改动 + 排练全绿 + 追加式改动」三件经核实的事实，而非设备层重新执行（见 IR11B-01）。
2. 未在构建服务器做针对性变异或复跑：第一部分已在同一次克隆上对四个新行为面做了 5 组变异（见 reviews/012）；对五任务旧行为面，用例集 superset 已机械证明旧用例原样在列且全绿，旧代码（Intake.kt 等）零改动，再加变异只能复述同一事实，成本（1 CPU 服务器）不成比例。
3. 摘要与门禁在 Linux x86-64 一次性克隆上实算；代码清单排除项以 specs/snapshot-inputs.json 现值为准。
4. 设备归档（evidence/device-20261209-normal/）内容本轮未逐字节复读，仅核对其存在性、记录字段与 note 一致性；细读已由 TASK-007/008 各轮审查完成。

verdict：TASK-002 = ready；TASK-005 = ready；TASK-006 = ready；TASK-007 = ready；TASK-008 = ready（阻断 0）
