# TASK-005「SLC-002 Android 批量收纳」重绑（TASK-006 后）审查报告

- 审查员：独立审查员（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。只读审查；主仓库未修改任何受跟踪文件，实验只在构建服务器一次性克隆（/home/fhdev/fh-rev-t25，用完即删）完成，全部命令与退出码见 `evidence/task-0025-rebind-t6.log`。
- 审查日期：2026-12-06（+08:00）。
- 本轮性质：TASK-006 改动了两任务共用的 Android 代码范围，TASK-005 原绑 `e408ff3b…` 的证据（`task-005-integration-005.json`、`task-005-review-005.json`，51281f4 合并增量的重绑记录）过期，本报告独立判断「TASK-006 的增量（`bf25f67..3d25be0`，27 文件 +2957/−202）有没有使 TASK-005 的既有审查结论失效」。

## 1. 所审 HEAD 与三项摘要

| 项 | 值 | 复核结果 |
| --- | --- | --- |
| 所审 HEAD（证据提交） | `500bc96e6b8c2b1e0c0ce3accbbeac420d2edd2a` | 一致，工作树干净 |
| 代码 HEAD | `3d25be01dfcc18f5d8765cab234a55900fa04b81` | 一致 |
| 增量 | 27 文件，+2957/−202（`git diff --stat bf25f67 3d25be0 -- apps/android tests/android`） | 一致 |
| SPEC `--digest` | `23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416` | 未变 |
| `--code-digest TASK-005` | `6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270` | 本机复算一致（与 TASK-002/006 同范围同值） |

- 服务端零改动：`git diff bf25f67 3d25be0 -- services tests/integration specs/contracts` 空输出——TASK-005 依赖的上传/回收站契约与行为未变。
- 旧绑定确认：`task-005-integration-005.json` 与 `task-005-review-005.json` 的 code_digest 均为 `e408ff3b…`。
- 门禁现状：8 FAIL 均为「TASK-002/TASK-005 缺当前代码证据」（4+4），重绑前中间态，不计 finding。
- 与审查输入清单的出入同 TASK-002 第九轮（`PatientListController.kt`、`InputValidation.kt` 实际零改动），见 `reviews/002-implementation-9.md` IR9A-01。

## 2. 增量归属（第 1 项，与 TASK-002 共用核实）

27 个文件与提交链（24 个提交，含合并 `7aef077` 并入 `67e516e`）见 `reviews/002-implementation-9.md` 第 1/2 节。与 TASK-005 直接相关的文件：`Intake.kt`、`DocumentApi.kt`、`Slice001DeviceTest.kt`（ac119 用例）、`DeviceTestSupport.kt`（会话清理）、`AppRoot.kt`（会话/路由）、`run-device.mjs`、`HttpFamilyApi.kt`。

## 3. 67e516e 拦截过滤器与 ac119（第 3 项核心之一）

`67e516e` 把 ac119 用例的 Instrumentation monitor 过滤器从 `IntentFilter(Intent.ACTION_OPEN_DOCUMENT)` 改为 `… .apply { addDataType("*/*") }`。**这是修复而非削弱 ac119**：

1. `ActivityResultContracts.OpenMultipleDocuments` 发出的 intent 固定携带 `type=*/*`；Android 的 IntentFilter 匹配规则要求 filter 声明了 dataType 才能匹配带 type 的 intent——旧过滤器**永远匹配不上**，`addMonitor(..., block=true)` 拦截在真机上不生效，会拉起真实系统文件选择器，本应用 Activity 进入 stopped 后语义树再无根节点（用例代码注释与新提交信息「避免在设备上拉起真实选择器」同口径）。即：旧写法下 ac119 在任何真实设备上不可执行；修正后才可执行。
2. 拦截仍为 `block=true` + 注入同一份夹具 result（clipData 两个 fixture URI）；ac119 的全部验收断言（失败项重试、重试用第一次声明的字节、移入回收站、恢复、两份在档）**逐行未动**。
3. 此修正属测试基建的可执行性修复，不改变被验证的产品行为；TASK-006 第一轮审查（reviews/006-implementation.md §3）同结论，本轮独立复核一致。

## 4. TASK-005 既有审查结论逐项核对（第 3 项核心之二）

对照 `evidence/task-005-review.log` 的三轮审查与最终复核意见（实现 a221ed5）与 51281f4 合并增量意见：

| TASK-005 既有结论 | 现状 | 结果 |
| --- | --- | --- |
| 重试冻结原件（第一轮）：重试不得重新读取 URI，用第一次声明的字节与会话 | `upload()` 中 `item.file ?: createTempFile`、`item.prepared ?: prepare(...)`、`item.session ?: api.create(..., item.key)` 三重冻结逐行未动（均为 diff 上下文行）；catch 分支的 failed 判定与 label 分类逐行未动 | **未动**，且 m2 变异实证套件仍咬此行为（见第 5 节） |
| 重试队列不被同批失败污染（第三轮）：单对象 404 保留其他项目的重试状态 | 同上，`upload(item)` 按项独立，未动 | **未动** |
| 家庭回收站（AC-114）与恢复 | `DocumentApi.restore`/`change` 零改动（diff 中仅在上下文出现）；`IntakePanel` 回收站切换（switchList）、恢复按钮、恢复对话框逐行未动 | **未动** |
| HEIC 转换与取样（第一轮） | `prepare()` 的 HEIC 分支（ImageDecoder 取样 ≤12MP → JPEG 95）逐行未动 | **未动** |
| 残缺成功响应按结果未定处理（第二轮）：`UncertainUploadResponse`、同键重放 | `complete()` 的响应校验条件逐行未动（diff 仅把返回值 Unit→String 供 recognize 使用，校验块原样）；`list` 的响应校验条件原样保留（仅在末尾新增 `needsReview=="true"` 时 `!it.needsReview` 的新分支，对 TASK-005 既有查询恒不触发），错误消息措辞微调不改变行为 | **未动** |
| 401 或列表 404 使在途旧响应失效并清空本地队列（第三轮） | `accessGeneration` 代次机制（load 前 `++`、响应回来比对 `generation != accessGeneration` 丢弃）、`clearAccess`（`uploads.cancelChildren()`、删临时文件、清 rows/docs/cursor、401→disconnect、404→提示）逐行未动，仅行号位移（bf25f67:130-161 → 现行 153-184） | **未动** |
| 会话清理（51281f4 合并增量）：清内存会话 + CLEAR_TASK 启动连接页 | `preconditions` 的 `container.disconnect()` 与 `launchApp` 的 `FLAG_ACTIVITY_CLEAR_TASK` 原样搬入 `DeviceTestSupport`；`AppRoot` 的 disconnect 路径零改动 | **未动** |
| 归档成功路径（AC-119 上传归档） | `api.complete(...)` 后原 `item.label = "已归档"; file.delete(); refreshAfterUpload()` 原样保留，仅在其后新增 `recognize(documentId)`（TASK-006 新增行为：fire-and-forget，`catch (Exception)` 吞掉且资料已在档，注释与实现一致「发起失败不影响已归档的事实」） | 归档语义**未动**；新增识别是归档后的附加动作 |

TASK-006 新增的与 TASK-005 交互的两点（均不削弱既有结论）：

- `IntakePanel` 资料标题行新增 `clickable(enabled = !vm.deleted, …) { onOpenDocument(doc.id) }`——回收站态（vm.deleted）不可点入核对页，与 TASK-005 的回收站语义一致且更明确；标题行 `heightIn(min = 48dp)` + `padding(vertical = 12dp)` 保持触控尺寸。
- 标题带「· 待核对」marker（needsReview 时）导致 ac119 的标题断言从精确文件名匹配放宽为「文件名 or 文件名· 待核对」双形态（`docTitle()`）——必要适配，唯一性断言（`size == 1`）与在档断言保留，记 IR5R-01。

## 5. 变异验证（第 5 项）

m2 变异（TASK-005 范围）：`Intake.kt` 把 `val data = item.prepared ?: withContext(Dispatchers.IO) { prepare(ctx, item.uri, file) }.also { item.prepared = it }` 改为每次重新 `prepare(ctx, item.uri, file)`（去掉原件冻结）——这正是 TASK-005 第一轮审查指出的缺陷（「重试重新读取 URI 可能得到不同字节」）的反向回归。预期红点：ac119 用例在重试前删除 fixture 文件，重试将重新读取已不可用的 URI 而失败，两份文件在档的断言无法满足。

结果（服务器一次性克隆 @500bc96，`run-device.mjs --rehearse --mode normal`）：**REHEARSE_EXIT=4，恰好 `ac119_batch_retry_then_delete_and_restore` FAILED**——`ComposeTimeoutException: Condition still not satisfied after 15000 ms`（重试后检验一未归档），其余 5 用例（含 ac003_ac004、ac401、Slice002）全绿。证明重绑后的排练套件仍咬 TASK-005 当年修复的核心行为。

另两组变异（基类触控阈值诊断、m1b 空操作对照）为 TASK-002 断言服务，对本任务的间接价值：ac119 在两次运行中均保持绿（控制组），佐证其断言不受触控/UI 变异干扰。全部命令与退出码见 `evidence/task-0025-rebind-t6.log`。

**复跑声明**：本轮未独立复跑 `run-integration.mjs`（采信 `evidence/task-006-review.log` 的复跑记录），理由与补偿同 `reviews/002-implementation-9.md` §5.3——其中与本任务直接相关的 `IntakeIntegrationTest.repeatedUploadAndTrashRoundTrip`（上传重试+回收站往返的真实服务端集成用例）在该复跑中 PASSED。

## 6. 重绑方式核实（第 6 项）

- `evidence/task-006-integration.log` 的 72 用例中，TASK-005 的验收锚点用例 `IntakeIntegrationTest > repeatedUploadAndTrashRoundTrip`（AC-107/114/119 的集成层对应，真实 services/api 的重复上传、回收站往返）**在列且 PASSED**；对照 51281f4 时代的重绑（55 用例运行共用 `task-005-merge-check.log`），TASK-005 既有单元/集成用例集在当前 72 用例运行中的对应部分全部在列且 PASSED（无用例消失或改名）。
- 以同一次运行作为两任务 integration 层绑定**成立**：模式与 51281f4 先例一致（两任务共用一份运行日志）；cases 只声明 AC-107/114/119 不变。
- 排练日志（`task-006-rehearsal-normal.log` / `-large-font.log`）只作 supporting、不作证据：符合 DEC-022。本轮自建克隆的基线排练（6/6 绿）为审查自证，不进入证据层。

## 7. Findings

| id | severity | blocking | status | title | detail | recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| IR5R-01 | info | no | open | ac119 标题断言放宽为双形态匹配（适配 TASK-006 的「· 待核对」marker） | 归档后自动识别使标题在「文件名」与「文件名 · 待核对」间漂移（完成时机不定），`docTitle()` 以 `hasText(name) or hasText("$name · 待核对")` 双形态匹配并保持 `size == 1` 唯一性。验收核心（文件在档且唯一、重试、回收站、恢复）逐行保留；放宽仅为容纳新增后缀，不构成期望削弱。前提「归档后标题形态不再稳定」已由 IR5R-02 记录 | 无需动作；TASK-008 设备验收沿用同一断言时无需再改 |
| IR5R-02 | info | no | open | 「归档完成」与「标题稳定」不再同一时刻（TASK-006 新增自动识别的行为面变化） | `Intake.kt` 归档成功后 fire-and-forget 发起识别（失败吞掉、不影响归档）。对 TASK-005 结论无影响（归档语义原样），但批量收纳的界面在归档后会继续变化（marker 出现时机不定）。ac119 已适配；家庭级回收站/恢复流程无此漂移 | 备查：未来若有以「标题不变」为前提的用例须显式等待稳定态 |

**无 blocking、无 major。** 未发现假 PASS/假证据、规约内部硬矛盾或硬规则违反（AGENTS.md 规则 5 专项核对：ac119 用例断言流程逐行保留，唯一适配（docTitle）不放松任何一条验收期望；重试/回收站/会话清理的既有修复全部原样在位且被 m2 证明仍被测试咬住）。

## 8. 结论

TASK-005 的既有审查结论（重试冻结原件、HEIC 转换、会话清理与 CLEAR_TASK 修复、401/列表 404 使在途旧响应失效、回收站语义、归档失败分类）在 TASK-006 增量后**全部未被削弱**：相关代码逐行未动或等价搬入基类，唯一的交互面变化（归档后自动识别、标题 marker、回收站态不可点入核对页）与 TASK-005 语义一致且不涉及任何一条 AC-107/114/119 验收期望的放松；67e516e 是使 ac119 在真机上可执行的修复；m2 变异证明测试套件仍咬重试冻结行为；重绑方式成立（共用 72 用例运行有先例、排练仅作 supporting）。无阻断项。

verdict: TASK-005 = ready
