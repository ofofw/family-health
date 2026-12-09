# TASK-002「SLC-001 Android 客户端首切片」第十轮增量（CHG-009 重绑）审查报告

- 审查员：独立审查员（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。只读审查；主仓库受跟踪文件零改动（`git status --porcelain` 为空），摘要复算、门禁与模拟实验全部在一次性 detached worktree 完成、用后已删，全部命令与退出码见 `evidence/task-00256-rebind-chg009.log`。
- 审查日期：2026-12-09（+08:00）。
- 本轮性质：CHG-009 规约批次（设备验收环境改为用户 VPS 上的 Android 10 模拟器、只跑 normal 模式、去掉系统放大字体与 TalkBack，DEC-023~025）后的重绑审查。本轮**代码零改动**，变化的是规约摘要与三份运行证据的规约快照；本报告独立回答三问：规约变化有没有使 TASK-002 既有结论失效、只换摘要不重跑是否成立、新口径给 TASK-007/008 埋了什么风险（附节 C）。

## 1. 所审 HEAD 与三项摘要

| 项 | 值 | 复核结果 |
| --- | --- | --- |
| 所审 HEAD | `30ccd964834fd97bb8f81bf2928a9c1ee83f60cb`（= C2，TASK-001/003/004 记录换新收口提交） | 一致，工作树干净、受跟踪文件零改动 |
| 代码 HEAD | `3d25be01dfcc18f5d8765cab234a55900fa04b81` | `git diff 3d25be0 HEAD -- apps/android tests/android` 仅 `tests/android/README.md`（12 行，6+/6−），Android 代码零改动 |
| 提交链 | `30ccd96` ← `4a977ce`（就绪复核收口）← `7e7c8b2`（勘误）← `027aed0`（证据重绑中间态）← `04d3f1a`（CHG-009 规约批次）← `add092d`（上轮所审证据提交） | 与任务书一致 |
| SPEC `--digest` | `f5766001ea16688e6f5de8c7c8ca0fc8ce4a3c0a8e21581f4b2065c5c57c428b` | 本机干净检出复算一致（上轮 `23993a92…`；勘误前中间值 `67d10e42…` 见 027aed0 与两份就绪记录 history） |
| TASKDEF `--task-digest` | `9ef68f118c2c4dd78b9249436453457e8be26980e30dc8d318ab51f537985d51` | 复算一致（上轮 `bddf222b…`） |
| `--code-digest TASK-002` | `6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270` | 复算一致，自 3d25be0 起未变（= TASK-005/006/007/008 同范围同值） |

- 服务端与契约零改动：`git diff add092d HEAD -- services/api tests/integration specs/contracts/openapi.json` 空输出——本任务依赖的服务端契约与行为未变。
- `.md` 不进代码摘要的依据在 `specs/snapshot-inputs.json`（implementation.exclude_suffixes 含 `.md`）：本批 `tests/android/README.md` 的改动因此不作废证据，且本机复算 CODE 摘要未变是实证。

## 2. 范围核对（审查内容 A）

**声明 1（代码零改动）——属实。**见第 1 节；`git diff 3d25be0 HEAD --stat -- apps/android tests/android` 只有 `tests/android/README.md`，服务端、集成测试、openapi.json 自 `add092d` 起零改动，CODE 摘要复算不变。

**声明 2（规约变化不触及三任务定义与验收文本）——属实。**程序化比对（日志 §6/§7）：

- TASK-002 的 `title`、`slice`、`cases`、`required_evidence`、`allowed_paths`、`depends_on`、`blocking_decisions` 与 `git show add092d:specs/tasks.json` 逐字段相同；唯一变化是 `note`（运行态溯源段）。TASK-001/003/004 变化全在运行态字段（evidence/note），任务定义字段层面 TASKDEF 的变化确实只来自 TASK-007/008（title 去「三模式」、status blocked→planned、blocking_decisions 加 DEC-023/024、note）。
- `specs/acceptance.json` 45 个用例中**只有 AC-401/403/404 变化**（AC-401 给定去掉「系统放大字体和TalkBack」；AC-403/404 标题去「三模式」、给定改为 emulator 37.3.10 + android-29 default x86_64 r8 / AVD fh-api29 / 宿主机无 KVM、当改为 normal 模式、则加「启动命令」）——AC-003/004/005 逐字节未变。注意点核对：AC-403 与 AC-003 只差一位编号，两者互不涉及（AC-403 的 diff 不触碰 AC-003）。
- AC-401/403/404 均 slice=SLC-005、均不在 TASK-002/005/006 的 cases 里；三任务完成门槛仍是 integration + independent_review，TASK-007/008 的 required_evidence 仍含 device + independent_review——设备义务一项不少地留在设备验收任务。

**声明 3（只换摘要、不重跑）——成立。**论证链：(a) 代码摘要不变（复算一致），绑定日志所代表的运行仍然是对当前代码的完整 Android 测试集运行（日志 HEAD=3d25be01、工作区干净、72 用例、RUNNER_EXIT=0）；(b) 规约变化只改设备验收口径（AC-401/403/404 与 TASK-007/008），不触及本任务的 cases 与完成门槛，集成层证据语义与设备口径解耦——重跑不会产生任何新信息；(c) 三份记录的净 diff = spec_digest 一行 + note 溯源段（日志 §10），运行数据字段零变化。与 CHG-008 重绑先例一致。

**声明 4（主代理对新口径设备风险的已知项）——核实属实，并有补充与细化，见附节 C。**(a) 模拟器 API 29 / Robolectric 排练固定 API 35（robolectric.properties）/ 构建服务器 SDK 36——三者口径在 README、runbook、DEC-020 中如实分离，属实；(b) 设备用例 6 个（Slice001 5 + Slice002 1）将在新环境由用户触发——属实，且 **Slice002DeviceTest 从未在任何设备/模拟器上执行过**（12-05 探路只跑了当时的 5 个 Slice001 用例），这是已知项里值得单列的最大未知数（附节 C R-1）；(c) normal 模式要求触摸浏览关闭、不依赖 TalkBack 安装——属实（run-device.mjs:82-93、189-192；用例开头断言 DeviceTestSupport.kt:96-105）；(d) 代码与测试里的「三模式」表述本批不动、large-font/talkback 保留为可选加严——属实（changes/009 §6.3；代码内注释实测仍在）。

## 3. 规约变化对既有结论的影响（审查内容 B）

上轮报告（reviews/002-implementation-9.md）逐条检查引用设备口径的结论：

| 上轮结论 | 依赖的设备口径 | 新口径下 |
| --- | --- | --- |
| 基类触控断言仍咬人（阈值变异红、空操作对照绿，§3/§5） | 无——变异验证全在 JVM 排练 normal 模式 | **成立**。断言本身密度无关（`DeviceTestSupport.kt:196-199` 以 `node.layoutInfo.density` 把 px 换算 dp），440dpi 下语义不变；48dp 换算与字体模式无关 |
| 重构后 5 用例验收断言逐条与 bf25f67 一致（§3） | 无 | **成立**（本轮代码零改动，静态事实不变） |
| IR2-19/IR2-20 挂起到 TASK-007（§7） | 「TASK-007 的设备运行会真实行使这两条路径」 | **维持挂起，但范围收窄**——normal 模式下 `pm path` 探测结果不参与判定（`run-device.mjs:150` 只在 TALKBACK_ON 时使用）；新镜像无 TalkBack、talkback 模式必以退出码 6 结束（探路实证、runbook §3 明文）。详见 findings 表 |
| 复跑声明采信 task-006-review.log（§5.3） | 无 | 不受影响 |

- **`command` 字段（含 `--rehearse --mode large-font`）与 supporting 大字号排练的定位**：记录里的三命令是「当时实际跑过什么」的历史事实；两份排练日志头都自标「JVM 排练（Robolectric，不是设备证据）」，按 DEC-022 只作 supporting_logs、不作证据——CHG-009 后 large-font 排练属 DEC-024 明文的「可选加严检查」，与记录内容无冲突，**没有任何一句话在新口径下变成假的**。可选补强：换新审查记录时给三份 integration note 各补一句「large-font 排练按 DEC-024 为可选加严检查，不属验收范围」，运行态字段、不改摘要（记 IR10A-01，非必改）。
- **「2026-12-07 CHG-009 规约批次 04d3f1a 后重绑：只换规约摘要」对两步换绑是否说清**：说清。第一句交代 04d3f1a 后的重绑，第二句（4a977ce 补入，git diff 7e7c8b2→4a977ce 实证）交代勘误提交 7e7c8b2 使摘要由 67d10e42… 换为 f5766001…——两步各自有锚，中间值在句中点名，追溯链完整（就绪复核 IR9R-06 已核实此点并 closed）。

## 4. 证据核对（审查内容 E）

`evidence/task-002-integration-t6.json` 逐字段核实（日志 §10/§11）：

- `spec_digest` = `f5766001…`、`code_digest` = `6fa53977…`，与本机干净检出复算一致；
- `cases` = ["AC-003","AC-004","AC-005"]，与 tasks.json 一致，只声明本任务验收；
- `exit_code` = 0 与绑定日志 `RUNNER_EXIT=0` 一致；`timestamp` = 2026-12-06T20:23:25+08:00 与日志末行 `end=2026-12-06T20:23:25` 一致；
- `output_path` = `evidence/task-006-integration.log` 存在，头部 HEAD=3d25be01（工作区干净）、尾部 46+17+9=72 用例、RESULT PASS；repo 行 `/home/fhdev/fh-android-work` 与 environment 字段「构建服务器」互相印证，**无「本机/干净检出」冒充**；
- `supporting_logs` 两份排练日志自 `add092d` 起逐字节未变（`git diff add092d HEAD -- <三份日志>` 为空），头部均自标「不是设备证据」；
- 三份 integration 记录相对 add092d 的净变化 = spec_digest + note 溯源段，`timestamp/exit_code/cases/code_digest/environment/supporting_logs/command/output_path` 零变化（git diff --numstat 与逐行 diff 实证）。

**无假证据。**

## 5. 门禁与检查器自测（审查内容 F）

- 当前门禁（预期中间态，按任务书不计 finding）：`python3 tools/check_specs.py` **6 FAIL**——TASK-002/005/006 各「证据规约快照过期」×2，来自三份仍绑 `23993a92…` 的审查记录（task-002-review-9 / task-005-review-t6 / task-006-review），GATE_EXIT=1；`python3 -m unittest discover -s tools/tests` **36 项中 1 项失败**（test_baseline，基线记录仍为 EV-SPEC-010）。
- 副本模拟（一次性 worktree @ 30ccd96，把三份审查记录的 spec_digest 换为 `f5766001…`）：**门禁 0 FAIL（GATE_EXIT=0）、检查器自测 36/36 OK**——TASK-001/003/004 已在 `30ccd96` 换新的前提下，三份 Android 审查记录换新即收口，与任务书预期一致。副本已删除。

## 6. 上轮 findings 逐条状态（审查内容 G，TASK-002 台账）

| id | 本轮状态 | 依据 |
| --- | --- | --- |
| IR2-05 | open（维持，接受为边界） | `InputValidation.kt:33/35` 本地 invalid/out_of_range 分野零改动；服务端 invalid 的 reason 差异原样存在 |
| IR2-07 | open（维持，接受） | 零代码改动；请求前 UUID 校验路径（InputValidation.kt:44/45）原样 |
| IR2-11 | open（维持，接受） | 绑定日志逐用例实跑（无 UP-TO-DATE 充数）；编译 UP-TO-DATE 属既有口径 |
| IR2-19 | open（维持挂起，**范围收窄**） | bare catch（run-device.mjs:149）仍在，但 normal 模式下探测结果不参与判定（:150 仅 TALKBACK_ON 使用）；新镜像无 TalkBack、talkback 退出 6 属预期（探路实证）——危害从「验收路径日志归因」降为「可选加严模式的日志归因」，**不再构成 TASK-007 normal 运行的前置修复项**；处置建议不变：下次触碰 run-device.mjs 时把 adb stderr/退出码带入探测日志 |
| IR2-20 | open（维持挂起） | 无假 PASS 通道：fail() 均带 ✗ 行与非零退出码，证据登记要求 exit_code=0 + RESULT PASS。**与「结果缺失 = 退出码 2」的报告纪律不冲突**——结果缺失路径（problems.push(2)）会走到 `RESULT FAIL (2)`（run-device.mjs:329/338），不打 RESULT 的只有 EnvironmentError→6 与 fail()→1/6 的路径。新口径下 VPS 上 exit 6 概率升高（软件模拟慢、adb 失败面变大），修复收益略升但仍属日志精度 → 维持挂起，届时把 EnvironmentError catch（:341）与 fail() 的环境分支（:142/144/151）补 `RESULT FAIL (6)` 行 |
| IR9A-01 | open（记录性） | 本轮任务书未再列错误清单；以 git 实际输出为准的口径延续 |
| IR9A-02 | open（备查） | 零代码改动；M3 框架 ≥48dp 兜底与设备口径无关 |
| IR10A-01（新） | open | 见 findings 表 |
| IR10A-02（新） | open | 见 findings 表 |

## 7. Findings

| id | severity | blocking | status | title | detail | recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| IR10A-01 | info | no | open | 三份 integration note 可补一句 large-font 排练的 CHG-009 定位 | 三份记录的 command 含 `--rehearse --mode large-font`、supporting_logs 含大字号排练日志。现有表述（排练不是设备证据、cases 只声明各自验收、CHG-009 不在 cases 范围）无假话，不构成缺陷；但 DEC-024 的「large-font/talkback 保留为可选加严检查」这一定位在 note 里没有落字，未来读者需自行到 DEC-024 对齐 | 换新三份审查记录时顺手在 note 末尾补一句「large-font 排练按 DEC-024 为可选加严检查，不属验收范围」。note 属运行态字段，不改摘要、不作废证据；不补也不阻断 |
| IR10A-02 | info | no | open | 「真机执行时」措辞在新口径下建议放宽为「设备执行时」 | `tests/android/README.md:43`（「真机执行时都走对话框界面」）与 `Slice002DeviceTest.kt:42`（「真机走填写日期对话框」）中的「真机」意为「设备模式（对比 JVM 排练）」，但 CHG-009 后的验收设备是**模拟器**，字面可能被读成「只有真机才走对话框路径」。语义无损（模拟器设备模式走同一分支），属措辞精度 | README 属 .md（不进代码摘要）可在收口顺手改「设备执行时（真机或模拟器）」；.kt 注释按 changes/009 §6.3 随下次代码改动同步，不单独为此改代码 |

**无 blocking、无 major。**未发现假 PASS/假证据、规约内部硬矛盾或硬规则违反（AGENTS.md 规则 5 专项核对：本批代码零改动、三任务 cases 验收文本逐字节未变、设备义务完整保留在 TASK-007/008，不存在借 CHG-009 放宽本任务门槛的路径）。

## 8. 结论

TASK-002 既有结论在 CHG-009 后**全部成立**：代码零改动（复算摘要一致）、规约变化不触及本任务 cases 与门槛（AC-003/004/005 逐字节未变）、只换摘要不重跑成立（绑定日志仍是对当前代码的完整测试集运行、重绑净 diff 仅摘要+溯源 note、与 CHG-008 先例同模式）、证据真实且逐字段相符；7 条 open 台账逐条核对维持，IR2-19 在新口径下范围收窄、不再前置，2 条新 info 均为措辞/补句级；门禁 6 FAIL 与 test_baseline 1 失败恰为「三份审查记录未换新」的预期中间态，副本模拟换新后 0 FAIL + 36/36。无阻断项。

verdict: TASK-002 = ready

---

## 附节 C：新口径给 TASK-007/008 埋的风险（静态分析）

> **归 TASK-007/008 的预警，非三任务阻断项。**依据：`run-device.mjs`、`DeviceTestSupport.kt`、`Slice001DeviceTest.kt`、`Slice002DeviceTest.kt`、两份 build.gradle.kts（minSdk 29）、`robolectric.properties`、探路记录（changes/009 §1、runbook §1/§3、提交 67e516e）。审查环境无 Java/Android SDK，未运行任何 Gradle。

**先说已排除的项（有代码与实证依据确认无风险，任务书点名要查的）：**

1. **48dp 触控断言在 1080x2340@440dpi 下的换算**：`DeviceTestSupport.kt:191-207` 用 `node.layoutInfo.density` 把 `touchBoundsInRoot` 像素换算 dp 后再比 48dp——密度无关，440dpi（2.75x）语义不变。无风险。
2. **数据库终态断言**：`[db]` 断言（run-device.mjs:313-328）是运行器侧 SQL 查询（harness 库），与设备无关。无风险。
3. **`adb reverse` 端口映射**：API 29 支持；探路（同一台 VPS 模拟器）实证 5/5 通过即含此路径。无风险。
4. **应用安装（userdebug test-keys 镜像）**：调试包安装为常规操作，探路实证。无风险。
5. **`ACTION_OPEN_DOCUMENT` 拦截**：修复后的形态（`addMonitor(IntentFilter(ACTION_OPEN_DOCUMENT).apply{addDataType("*/*")}, block=true)`，Slice001DeviceTest.kt:187-189）已在探路实证——67e516e 的提交信息记录了缺陷形态（不声明 dataType → 真实 DocumentsUI 拉起 → `IllegalStateException: No compose hierarchies found`），修复当晚（12-05）同一模拟器上 ac119 通过。block=true 在拦截点就注入夹具结果、不依赖系统选择器版本行为。无已知风险。
6. **UiDevice/Compose 测试 API 在 API 29 的可用性**：compose ui-test（BOM 2025.12.01）与 androidx.test runner 1.7.0 的支持范围均覆盖 API 29；探路在 API 29 上跑通了含 preconditions 全部断言（UiAutomation、keyguard、无障碍状态、字体缩放）的 5 个用例——`getUiAutomation(int)` 在 API 29 可用已被实证。无已知风险。

**风险清单（按严重度）：**

| # | severity | 归属 | 风险 | 代码/规约依据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| R-1 | medium | TASK-008 | **Slice002DeviceTest 首次上设备**：该用例（377 行、100+ 步断言）从未在任何设备/模拟器执行——12-05 探路只含当时 Slice001 的 5 用例；且**两处对话框文本输入只在设备分支**（填写日期 Slice002DeviceTest.kt:249-253、更正数值 :271-275）因 Robolectric 对话框输入框限制从未真跑过 | 用例 KDoc、tests/android/README.md:39-43、006 审查 §8；runbook §6.5 已列复核点 | 无需提前改代码；TASK-008 首跑把「两处对话框路径真实走通」与耗时列为核对点（runbook §6.5 已有）；超时类失败如实记录、不放宽等待（runbook §4 明文） |
| R-2 | low | TASK-007/008 | 软件渲染（TCG，无 KVM）下的等待时间：每用例冷启动 + `launchApp` 15s await（DeviceTestSupport.kt:125）+ preconditions 唤醒/解锁 5s 窗口（:90-95）；Slice001 全流程探路实测 ~9 分钟/两模式（23:19→23:28），Slice002 单用例更长，页切换动画、轮询刷新（1.5s×40）都叠在慢渲染上 | runbook §1（冷启动 3-4 分钟）、§3（一轮 ~十分钟量级，待实测）；await 上限 10-15s 属既有口径 | 按 runbook 口径如实记录耗时与超时失败；主代理修复回原环境复跑（DEC-025），不为凑通过放宽等待 |
| R-3 | low | TASK-007/008（证据登记） | **来源标注的 AVD 一项只能靠带回包**：该镜像不报 AVD 名，`[device] 来源` 行将是 `avd=-`（run-device.mjs:209 读 `ro.boot.qemu.avd_name`），AC-403/404 的「则」要求证据标明 AVD 配置与启动命令——运行器输出本身证明不了 AVD 名 | runbook §1（「该镜像不报 AVD 名…带回的包里要有 config.ini」）、§5/§6（avd-fh-api29-config.ini、emulator-start-command.sh） | 登记证据时必须核对 config.ini + 启动命令 + 指纹四件套，不能只看日志 `[device]` 行；来源对不上就不登记（runbook §6.2 已写） |
| R-4 | info | TASK-007/008 | 运行器 IR2-19/IR2-20 路径在慢环境更易被行使：设备中途离线/adb 失败 → EnvironmentError → 退出码 6 且无 `RESULT FAIL` 行；`pm path` bare catch 把「离线」并成「未装 TalkBack」（normal 模式下无判定影响） | run-device.mjs:149-152、:341、fail() :142/144/151；reviews/002-implementation-9.md §7 | 维持挂起；随第一次 run-device.mjs 代码改动一并修（届时三任务证据本就随摘要作废重取，修运行器零额外成本） |
| R-5 | info | TASK-007/008（记录） | `FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES` 的平台保证自 API 33 起；normal 模式只需触摸浏览关闭断言（探路在 API 29 通过），且该镜像无 TalkBack、talkback 模式必以 6 退出——**验收无影响**；仅将来若在 API 29 跑可选 talkback 加严模式，该 flag 的抑制语义未经 API 29 验证 | DeviceTestSupport.kt:84；常量文档级别 API 33；runbook §3 | 无需动作；在 TASK-007/008 note 里备查一句即可 |
| R-6 | info | 操作纪律 | VPS 磁盘余量 ~2.5G（94%）而设备运行追加 Gradle 构建产物与两个 APK 安装；同机还承担构建/集成（DEC-023） | runbook §1/§2（≥1.5G 先清理）、§7 铁律 | 按 runbook §2 清单执行；无需代码动作 |

与新口径的关系说明：R-1/R-2 的根源（设备首跑、慢）在 CHG-008 时代已存在，CHG-009 只是让「什么时候真的跑」临近了（TASK-007/008 转 planned）；去掉 large-font/talkback 后首轮验证义务收敛为 normal 一轮，R-1 的两处对话框路径在 normal 轮次即会执行到，不存在「被砍掉的模式漏掉关键路径」的情况。
