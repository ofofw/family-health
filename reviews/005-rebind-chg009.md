# TASK-005「SLC-002 Android 批量收纳」重绑（CHG-009）审查报告

- 审查员：独立审查员（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。只读审查；主仓库受跟踪文件零改动，摘要复算、门禁与模拟实验全部在一次性 detached worktree 完成、用后已删，全部命令与退出码见 `evidence/task-00256-rebind-chg009.log`（三任务共用）。
- 审查日期：2026-12-09（+08:00）。
- 本轮性质：CHG-009 规约批次（设备验收环境改为用户 VPS 上的 Android 10 模拟器、只跑 normal 模式、去掉系统放大字体与 TalkBack，DEC-023~025）后的重绑审查。本轮代码零改动，本报告独立回答三问：规约变化有没有使 TASK-005 既有结论失效、只换摘要不重跑是否成立、新口径给 TASK-007/008 埋了什么风险（集中清单在 `reviews/002-implementation-10.md` 附节 C，本报告引用并补充本任务视角）。

## 1. 所审 HEAD 与三项摘要

| 项 | 值 | 复核结果 |
| --- | --- | --- |
| 所审 HEAD | `30ccd964834fd97bb8f81bf2928a9c1ee83f60cb`（= C2） | 一致，工作树干净、受跟踪文件零改动 |
| 代码 HEAD | `3d25be01dfcc18f5d8765cab234a55900fa04b81` | `git diff 3d25be0 HEAD -- apps/android tests/android` 仅 `tests/android/README.md`（.md 不进代码摘要），代码零改动 |
| SPEC `--digest` | `f5766001ea16688e6f5de8c7c8ca0fc8ce4a3c0a8e21581f4b2065c5c57c428b` | 本机干净检出复算一致（上轮 `23993a92…`；勘误前中间值 `67d10e42…` 属 027aed0 中间态） |
| TASKDEF `--task-digest` | `9ef68f118c2c4dd78b9249436453457e8be26980e30dc8d318ab51f537985d51` | 复算一致（上轮 `bddf222b…`） |
| `--code-digest TASK-005` | `6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270` | 复算一致，自 3d25be0 起未变（= TASK-002/006/007/008 同范围同值） |

- 服务端与契约零改动：`git diff add092d HEAD -- services/api tests/integration specs/contracts/openapi.json` 空输出——上传/回收站/重试的上游契约与行为未变。

## 2. 范围核对（审查内容 A）

**声明 1（代码零改动）——属实。**见第 1 节。

**声明 2（规约变化不触及三任务定义与验收文本）——属实。**程序化比对（日志 §6/§7）：

- TASK-005 的 `title`、`slice`、`cases`（AC-107/114/119）、`required_evidence`、`allowed_paths`、`depends_on`、`blocking_decisions` 与 `add092d` 版逐字段相同，唯一变化是 `note`。
- `specs/acceptance.json` 45 用例中只有 AC-401/403/404 变化；**AC-107/114/119 逐字节未变**（AC-119 的设备口径声明由复用它的 AC-404 承担，两者编号相邻但互不涉及）。
- AC-401/403/404 均 slice=SLC-005、不在三任务 cases 里；TASK-005 完成门槛仍是 integration + independent_review，设备义务在 TASK-008（AC-404，required_evidence 仍含 device + independent_review）。

**声明 3（只换摘要、不重跑）——成立。**代码摘要不变（复算一致），绑定日志（`evidence/task-006-integration.log`：HEAD 3d25be01、工作区干净、72 用例、RUNNER_EXIT=0、RESULT PASS）仍是对当前代码的完整 Android 测试集运行，其中含本任务验收锚点用例 `IntakeIntegrationTest > repeatedUploadAndTrashRoundTrip`（PASSED，上轮已逐用例核对）；规约变化只改设备验收口径、不触及 AC-107/114/119 与完成门槛——重跑不产生新信息。三份记录净 diff = spec_digest + note 溯源段（日志 §10），运行数据字段零变化。

**声明 4（已知设备风险项）——核实属实**；集中清单与补充见 `reviews/002-implementation-10.md` 附节 C（R-1~R-6）。与本任务直接相关的一条：ac119 的 `ACTION_OPEN_DOCUMENT` 拦截属已排除项（见第 3 节）。

## 3. 规约变化对既有结论的影响（审查内容 B）

**ac119 系统文件选择器拦截判定（上轮 §3 核心）——成立且已获新环境实证。**上轮结论：`67e516e` 把过滤器补上 `addDataType("*/*")` 是使 ac119 在真机上可执行的修复（不声明 dataType 时 IntentFilter 匹配不上固定带 `type=*/*` 的 intent，会拉起真实系统选择器）；拦截仍为 `block=true` + 注入同一夹具 result，ac119 全部验收断言（重试、重试用第一次声明的字节、移入回收站、恢复、两份在档）逐行未动。本轮核实：

- 代码零改动 → 该结论的静态事实原样成立；
- `67e516e` 提交信息记录的缺陷形态（真实 DocumentsUI 拉起 → `IllegalStateException: No compose hierarchies found`）与修复，**已在 12-05 探路中于同一台 VPS 的 API 29 模拟器上实证通过**（探路 normal 5/5 含 ac119）——即「拦截在 API 29 AOSP 镜像上工作」不是推测，是有运行记录的事实；
- 拦截机制（`Instrumentation.addMonitor(block=true)`）在拦截点注入结果，不依赖具体系统选择器版本的行为 → 新口径（normal 模式、AVD fh-api29）下结论完整成立。

**上轮其余结论逐项**（重试冻结原件、重试队列隔离、回收站/恢复、HEIC 转换、残缺成功响应、401/404 清空在途、会话清理、归档语义 + fire-and-forget 识别）：全部是纯客户端/契约行为结论，不依赖任何设备口径；本轮代码零改动 → 原样成立。m2 变异（重试去冻结）的证明在 JVM 排练 normal 模式，与模式无关 → 成立。IR5R-01 的 docTitle 双形态断言：识别 marker（「· 待核对」）的出现时机与字体/模式无关，normal-only 验收下同样适用，上轮「TASK-008 沿用同一断言时无需再改」的建议继续有效。

**`command` 含 large-font 排练与 supporting 排练日志的定位**：与 TASK-002 第十轮同一判断——历史事实、supporting 按 DEC-022 不作证据、DEC-024 下属可选加严检查，无一句话变成假的；可选补句建议见 IR10A-01（`reviews/002-implementation-10.md`）。「04d3f1a 后重绑只换摘要」+「勘误 7e7c8b2 后 67d10e42→f5766001」两句对两步换绑的交代完整（4a977ce 补入勘误句实证见 TASK-002 第十轮 §3）。

## 4. 证据核对（审查内容 E）

`evidence/task-005-integration-t6.json` 逐字段核实（日志 §10/§11）：

- `spec_digest` = `f5766001…`、`code_digest` = `6fa53977…` 与复算一致；`cases` = ["AC-107","AC-114","AC-119"] 与 tasks.json 一致；
- `exit_code` = 0 与日志 `RUNNER_EXIT=0` 一致；`timestamp` = 2026-12-06T20:23:25+08:00 与日志末行 `end=2026-12-06T20:23:25` 一致；
- `output_path` 存在且头部/尾部内容相符（HEAD=3d25be01、工作区干净、46+17+9=72、RESULT PASS）；repo 行与 environment 字段同为构建服务器，**无「本机/干净检出」冒充**；
- `supporting_logs` 两份排练日志逐字节未变、头部自标「不是设备证据」；
- 三份记录净变化 = spec_digest + note 溯源段（git diff --numstat 实证）。**无假证据。**

## 5. 门禁与检查器自测（审查内容 F）

同三任务共用核对（详见 `reviews/002-implementation-10.md` §5 与日志 §8/§9）：当前门禁 6 FAIL + unittest 36 中 1 失败（test_baseline）= 三份审查记录未换新的预期中间态；副本（一次性 worktree @ 30ccd96）模拟换新三份审查记录后 **0 FAIL + 36/36 OK**。副本已删除。

## 6. 上轮 findings 状态（审查内容 G）

| id | 本轮状态 | 依据 |
| --- | --- | --- |
| IR5R-01 | open（维持） | 零代码改动；docTitle 双形态与模式无关，normal 验收下 TASK-008 沿用同一断言无需再改（原建议继续有效） |
| IR5R-02 | open（维持） | 零代码改动；归档后 marker 时机不定的行为面与设备口径无关 |

本轮无新发现（IR5C-xx 未启用）：CHG-009 未引入任何触及 TASK-005 结论或证据的新事实；ac119 拦截属已实证项，不需要 finding 承载。

## 7. Findings

（无新 finding。上轮 IR5R-01、IR5R-02 维持 open，状态见第 6 节表。）

**无 blocking、无 major、无新增。**未发现假 PASS/假证据、规约内部硬矛盾或硬规则违反。

## 8. 结论

TASK-005 既有审查结论在 CHG-009 后**全部成立**：ac119 拦截判定不但未被削弱，还获得了 12-05 探路在目标环境（API 29 AOSP 模拟器）上的运行实证；其余结论均为不依赖设备口径的纯客户端/契约行为且代码零改动；规约变化不触及 AC-107/114/119 与完成门槛；只换摘要不重跑成立（绑定日志含验收锚点用例、净 diff 仅摘要+溯源 note）；证据逐字段真实；两条 open info 维持。无阻断项。

verdict: TASK-005 = ready
