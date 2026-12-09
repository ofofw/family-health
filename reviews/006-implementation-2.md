# TASK-006「Android 疑点核对」（SLC-002）第二轮增量（CHG-009 重绑）审查报告

- 审查员：独立审查员（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。只读审查；主仓库受跟踪文件零改动，摘要复算、门禁与模拟实验全部在一次性 detached worktree 完成、用后已删，全部命令与退出码见 `evidence/task-00256-rebind-chg009.log`（三任务共用）。
- 审查日期：2026-12-09（+08:00）。
- 本轮性质：CHG-009 规约批次（设备验收环境改为用户 VPS 上的 Android 10 模拟器、只跑 normal 模式、去掉系统放大字体与 TalkBack，DEC-023~025）后的重绑审查。本轮代码零改动，本报告独立回答三问：规约变化有没有使 TASK-006 既有结论失效、只换摘要不重跑是否成立、新口径给 TASK-007/008 埋了什么风险（集中清单在 `reviews/002-implementation-10.md` 附节 C，本报告引用并补充本任务视角）。不重做第一轮全量审查（reviews/006-implementation.md verdict ready，本轮抽查与其代码事实相符）。

## 1. 所审 HEAD 与三项摘要

| 项 | 值 | 复核结果 |
| --- | --- | --- |
| 所审 HEAD | `30ccd964834fd97bb8f81bf2928a9c1ee83f60cb`（= C2） | 一致，工作树干净、受跟踪文件零改动 |
| 代码 HEAD | `3d25be01dfcc18f5d8765cab234a55900fa04b81` | `git diff 3d25be0 HEAD -- apps/android tests/android` 仅 `tests/android/README.md`（.md 不进代码摘要），代码零改动 |
| SPEC `--digest` | `f5766001ea16688e6f5de8c7c8ca0fc8ce4a3c0a8e21581f4b2065c5c57c428b` | 本机干净检出复算一致（上轮 `23993a92…`；勘误前中间值 `67d10e42…` 属 027aed0 中间态） |
| TASKDEF `--task-digest` | `9ef68f118c2c4dd78b9249436453457e8be26980e30dc8d318ab51f537985d51` | 复算一致（上轮 `bddf222b…`） |
| `--code-digest TASK-006` | `6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270` | 复算一致，自 3d25be0 起未变（= TASK-002/005/007/008 同范围同值） |

- 服务端与契约零改动：`git diff add092d HEAD -- services/api tests/integration specs/contracts/openapi.json` 空输出——核对 API、409 语义与 AC-110 服务端契约未变。

## 2. 范围核对（审查内容 A）

**声明 1（代码零改动）——属实。**见第 1 节。

**声明 2（规约变化不触及三任务定义与验收文本）——属实。**程序化比对（日志 §6/§7）：

- TASK-006 的 `title`、`slice`、`cases`（AC-102/110/120）、`required_evidence`、`allowed_paths`、`depends_on`、`blocking_decisions` 与 `add092d` 版逐字段相同，唯一变化是 `note`。
- `specs/acceptance.json` 45 用例中只有 AC-401/403/404 变化；**AC-102/110/120 逐字节未变**；AC-404（收纳与核对）虽承接本切片的设备验收，但它是 SLC-005 的独立用例、不在本任务 cases 里。
- 本任务完成门槛仍是 integration + independent_review；设备义务在 TASK-008（AC-404，required_evidence 仍含 device + independent_review，status planned）。

**声明 3（只换摘要、不重跑）——成立。**代码摘要不变（复算一致）；绑定日志（`evidence/task-006-integration.log`：本任务自己的 integration 运行，HEAD=3d25be01、工作区干净、46 单元 + 17 集成 + 9 应用单元 = 72、RUNNER_EXIT=0、RESULT PASS）仍是对当前代码的完整测试集运行，ReviewApiTest 10、ReviewIntegrationTest 2、ReviewQueueViewModelTest 5、Slice002DeviceTest 排练均在其中（上轮已逐用例核对）；规约变化只改设备验收口径、不触及 AC-102/110/120 与完成门槛——重跑不产生新信息。三份记录净 diff = spec_digest + note 溯源段（日志 §10）。

**声明 4（已知设备风险项）——核实属实**；集中清单见 `reviews/002-implementation-10.md` 附节 C。与本任务最相关的一条：R-1——**Slice002DeviceTest 从未在任何设备/模拟器上执行过**（12-05 探路只有当时的 5 个 Slice001 用例），两处对话框文本输入（`Slice002DeviceTest.kt:249-253` 填写日期、`:271-275` 更正数值）只在设备分支、从未真跑，TASK-008 首跑将首次行使；runbook §6.5 已把「两处对话框真实走通 + IR6T-01」列入复核清单。

## 3. 规约变化对既有结论的影响（审查内容 B）

**第一轮对「对话框输入在排练里改走接口」的判定（reviews/006-implementation.md §8）——在新口径下完全成立。**该判断的三个依据逐一复核：

1. **完成门槛不含设备层（DEC-022）**：CHG-009 未改门槛（程序化比对证实 required_evidence 零变化），依据一原样成立。
2. **被替换的只是输入手段、设备路径写回同一份源码、由设备验收执行**：CHG-009 后「设备执行」= normal 模式的模拟器（TASK-008/AC-404）。核对两处替换路径：填写日期对话框（:249-253）与更正数值对话框（:271-275）的执行条件都是 `!Rehearsal.active`，与字体缩放、无障碍状态**均无关**——被砍掉的 large-font/talkback 轮次本来也走这两个分支，normal-only 收窄执行次数但不缩小被验证行为集合。原报告「TASK-008 的 AC-404 在模拟器三模式下会执行到」一句中的「三模式」随规约变化自然收窄为 normal 模式，语句实质（设备执行会走到）不变。
3. **说明到位**：`tests/android/README.md:43`、用例 KDoc（:41-42）、证据 note 三处同口径说明仍在（「真机执行时」措辞的字面精度问题记在 IR10A-02，`reviews/002-implementation-10.md`）。

结论：第一轮的「接受，不构成验收期望削弱」判定维持，且其注意义务（TASK-008 必须真实验证两处对话框输入路径）已落进 runbook §6.5 的收尾核对清单——落实路径比第一轮审查时更明确了。

**上轮其余结论**：7 条声明核实、409 细分、版本冲突两来路、AC-110 重跑语义、`[db]` 终态断言（变异 5 证明）等均为纯客户端/契约/运行器结论，不依赖设备口径；代码零改动 → 原样成立。§5 的 large-font 排练复跑只作 supporting（DEC-022）→ 与 CHG-009 不冲突。

**`command` 含 large-font 排练与 supporting 日志的定位**：同 TASK-002 第十轮判断（IR10A-01 的可选补句建议同样适用于本任务记录）；「04d3f1a 后重绑只换摘要」+ 勘误句对两步换绑的交代完整（见 `reviews/002-implementation-10.md` §3）。

## 4. 证据核对（审查内容 E）

`evidence/task-006-integration.json` 逐字段核实（日志 §10/§11）：

- `spec_digest` = `f5766001…`、`code_digest` = `6fa53977…` 与复算一致；`cases` = ["AC-102","AC-110","AC-120"] 与 tasks.json 一致；
- `exit_code` = 0 与日志 `RUNNER_EXIT=0` 一致；`timestamp` = 2026-12-06T20:23:25+08:00 与日志末行 `end=2026-12-06T20:23:25` 一致；
- `output_path` 存在且相符；repo 行与 environment 字段同为构建服务器 fh-android-work，**无「本机/干净检出」冒充**；
- `supporting_logs` 两份排练日志逐字节未变、头部自标「JVM 排练（Robolectric，不是设备证据）」；
- 三份记录净变化 = spec_digest + note 溯源段（git diff --numstat 实证）。**无假证据。**

## 5. 门禁与检查器自测（审查内容 F）

同三任务共用核对（详见 `reviews/002-implementation-10.md` §5 与日志 §8/§9）：当前门禁 6 FAIL + unittest 36 中 1 失败（test_baseline）= 预期中间态；副本模拟换新三份审查记录后 **0 FAIL + 36/36 OK**。副本已删除。

## 6. 上轮 findings 状态（审查内容 G）

| id | 本轮状态 | 依据 |
| --- | --- | --- |
| IR6-01 | **resolved**（维持） | 收口提交已回改：`tests/android/README.md` 现为「版本为 1/3/5、核对用例的数值 4 条已确认、1 条已驳回」，与运行器断言（run-device.mjs:316-320）一致，本轮逐字复核 |
| IR6-02 | open（维持，不提前处理） | 三条字符串（review_confirmed/review_unknown/review_patient_required）grep 复核仍零引用。删除须改 `.kt` → 变更代码摘要 → 作废三任务刚换绑的证据，与 CHG-009 §6.3「随 TASK-007/008 第一次代码改动同步」同一逻辑；与设备口径无关，新口径不构成提前处理的理由 |
| IR6-03 | open（维持，不提前处理） | KDoc 错位仍在（`DocumentReviewScreen.kt:470-473` 实测）；同上，注释挪位也动 `.kt`，成本收益不变 |
| IR6T-01 | open（维持，不提前处理） | 固定索引定位（`clickables("驳回")[3]` 等）在 TASK-008 首次真跑 Slice002 时相关性上升，但夹具由运行器固定注入（run-device.mjs:253-275），正常情况下正确；修改定位器 = `.kt` 变更 = 作废证据 → 维持 open，runbook §6.5 已把它列为 TASK-007/008 复核项，届时夹具若有变更按原建议改按行内文字组合定位 |

本轮无新发现（IR6-04 起与 IR6T-02 起未启用）：CHG-009 未引入触及 TASK-006 结论的新事实；设备首跑风险属 TASK-007/008 的预警（附节 C R-1），不是本任务 finding。

## 7. Findings

（无新 finding。上轮 IR6-01 resolved，IR6-02/IR6-03/IR6T-01 维持 open，状态见第 6 节表。）

**无 blocking、无 major、无新增。**未发现假 PASS/假证据、规约内部硬矛盾或硬规则违反（AGENTS.md 规则 5 专项核对：本批代码零改动、AC-102/110/120 验收文本逐字节未变、第一轮的排练分支判定在新口径下依据完整，不存在借 CHG-009 放宽本任务门槛的路径）。

## 8. 结论

TASK-006 既有结论在 CHG-009 后**全部成立**：核心判定（排练对话框替换不削弱验收期望）的三依据在新口径下逐条复核有效，两处设备对话框路径与 normal-only 收窄无冲突且已列入 TASK-008 复核清单；代码零改动、规约变化不触及本任务 cases 与门槛、只换摘要不重跑成立、证据逐字段真实；IR6-01 维持 resolved，三条 open info 维持且均有「不提前处理」的明确理由（改动即作废三任务证据、与设备口径无关）。无阻断项。

verdict: TASK-006 = ready
