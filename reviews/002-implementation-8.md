# TASK-002 第八轮（增量）实现审查报告

- 审查员：claude-sonnet-5-5（独立审查子代理，独立于实现代理与切片就绪审查员；未读取实现代理对话记录，结论只依据仓库内容与本轮任务书）
- 日期：2026-12-05（+08:00）
- 所审 HEAD = `cff7ebc1b076c08dcaaf96b813a1a5593075a227`（短 `cff7ebc`），主仓库工作树干净
- 上轮基线 = `284f1dc`（第七轮所审）；本轮重点：CHG-008（DEC-022）对 TASK-002 任务定义变化的合规性，以及把 TASK-002 翻 done 的证据支撑

## 摘要值（本机 HEAD；括号内为服务器一次性克隆干净树 ff807f2 复算值）

| 项 | 值 |
| --- | --- |
| SPEC | `23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416`（同） |
| TASKDEF | `bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d`（同） |
| TASK-002 CODE | `2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`（同） |

服务器干净树（`/home/fhdev/fh-rev8`，detach `ff807f2`，porcelain 0 行）三项复算与本机 HEAD 及绑定证据逐字一致；克隆用完已删，磁盘恢复 2.9G。命令与输出详见 `evidence/task-002-review-8.log`。

## A. 范围零改动核对 — 通过

`git diff 2d0a88c HEAD --stat -- apps/android tests/android` 仅 `tests/android/README.md`（1 文件，2 增 2 删）：`:17` 设备口径行与 `:37` 排练归属行，均为 CHG-008 归属同步措辞，`.md` 不进代码摘要；`apps/android/` 零改动。任务书措辞为「一行」，实际是两行改写，实质（仅 .md、代码零改动）不变。`--code-digest TASK-002` 本机、本机一次性副本、服务器干净树三处一致（`2cab66ef…`）。

## B. 任务定义变化的合规性 — 合规（本轮重点）

### B1. TASK-002 对象逐字段比对（`git diff 284f1dc HEAD -- specs/tasks.json` + 程序化比对）

变化恰为任务书所述三处，外加一处非定义字段：

1. `cases`：`[AC-003, AC-004, AC-005, AC-403]` → `[AC-003, AC-004, AC-005]`；
2. `required_evidence`：`[integration, device, independent_review]` → `[integration, independent_review]`；
3. `note`：重写（头部补「当前（CHG-008/DEC-022）：AC-403 与 device 层移交 TASK-007…历史备注仅作追溯」，历史原文保留）；
4. `evidence[1]`：`task-002-review-6.json` → `task-002-review-7.json` —— 非定义字段（status/evidence/note 运行态），系第七轮审查后的收口换绑（`b9b27a0`），预期内。

`id`、`title`、`slice`、`blocking_decisions`（DEC-006/DEC-008）、`requirements`、`allowed_paths`、`depends_on`（TASK-001）逐字段零变化（程序化比对确认）。

### B2. AC-403 义务移交完整性

- 新立 **TASK-007「Android 模拟器三模式验收（家庭档案）」**：slice = **SLC-001**（与 TASK-002 同切片）✓；`cases = [AC-403]` ✓；`required_evidence = [device, independent_review]` 含 device ✓；`depends_on = [TASK-002]` ✓；status = blocked（等模拟器环境，不阻塞他任务）。
- **AC-403 原文未动**（两版 `acceptance.json` 逐字相等）；**AC-401 未动**；AC-119/120 的 then 仅把「设备验收口径按 DEC-011」改为「设备验收按 DEC-011 口径独立为 AC-404，由设备验收任务执行（DEC-022）」，验收义务经 AC-404/TASK-008 保留。
- SLC-002 对称：AC-404 新立并登记 SLC-005.cases，TASK-008（deps TASK-005+006，required 含 device，blocked）承接。
- 45 个 AC 全部 `specified`。

### B3. 有没有借机放宽别的门槛

- TASK-005/006 去 device：非暗手——DEC-022 明文记录为「同一口径推广到 TASK-005/006（同一切片的后续 Android 任务会遇到同一外部条件）」并给出回退说明（恢复设备门槛须用户确认）；changes/008 首段同样披露；义务经 AC-404/TASK-008 保留，弱化的只是归属与时机。
- TASK-004 `blocked → done`：带 contract/integration/independent_review 三层证据与三轮 ready 审查的完成态，非放宽。
- 其余任务（TASK-001/003）仅 evidence 换绑与 note 追记，定义字段零变化。
- DEC-011 修订句（AC-403 改由 TASK-007 承担、功能任务不以设备层为完成门槛、其余口径不变）↔ DEC-022（完成门槛 = integration + independent_review、按切片设独立设备验收任务、AC-401 仍为 SLC-005 发布门槛）↔ `specs/slices/001-family-access.md` 首尾段（TASK-002 新门槛与 TASK-007 状态指引）↔ `specs/workflow.md`（device 层口径补 DEC-022）四处口径一致。

### B4. 授权范围独立判断（本轮重点）

选项 2 逐字原文（changes/008 已按 IR8R-04 补记）：「**改规约**（CHG-008）：调整 TASK-005 的依赖或 AC-403 的归属，让 Android 侧先推进。这属于定义变更，需要过就绪审查。」

- TASK-002 去 AC-403 就是「AC-403 的归属」调整的直接对象（TASK-002 → TASK-007），落在原文逐字授权内。
- TASK-002 去 device 门槛是该归属调整不可分的机械后果：device 层在 TASK-002 的唯一职能就是承载 AC-403；保留 device 而无 AC-403 会使 `required_evidence` 指向一个没有任何 case 可覆盖的证据层，done 在新定义下永不可达。且 DEC-022 对新门槛有明文（integration + independent_review）。
- 程序性要求「需要过就绪审查」已满足：两份切片就绪记录重绑当前 SPEC `23993a92…` 与 TASKDEF `bddf222b…` 并经独立复核（`reviews/008-readiness-rebind.md`，SLC-001/002 均 rebind_ready）。
- 时序矛盾核查：同日 19:21 用户选「先不做、TASK-002 挂着」是对**当时时点执行**的决定（不联动另一台机器的手工测试），23:56 改选「2」是 TASK-004 收口后对**定义**的决定；changes/008 已逐字补记两段及先后关系，无矛盾。
- 边界说明：推广到 TASK-005/006 并新立 AC-404/TASK-008 超出选项 2 原文逐字（原文未点名 TASK-006/AC-404/TASK-008），但目的句「让 Android 侧先推进」覆盖之、DEC-022 明文记录为按同一依据的工程执行、设备义务未取消且可逆、独立就绪复核已给 rebind_ready——本审查员独立判断为授权方向的成体系落实，不构成借机放宽，不立 finding。
- 就绪复核依据浓缩转述、未单独评估 TASK-002 的缺口，已由本轮 B1–B4 独立补足。

**B 结论：TASK-002 的定义变化合规，授权链条完整、记录透明、义务无净损失。**

## C. integration 证据重绑核对 — 通过

`evidence/task-002-integration.json` 逐字段：

| 字段 | 值 | 判定 |
| --- | --- | --- |
| spec_digest | `23993a92…` | 当前值 ✓ |
| code_digest | `2cab66ef…` | 当前值 ✓ |
| cases | `[AC-003, AC-004, AC-005]` | **无 AC-403 夹带**——不构成「证据冒领已移交的验收」，无需给严重度 ✓ |
| exit_code | 0 | ✓ |
| timestamp | `2026-12-04T16:36:28.212Z` | 与日志首部时间逐字一致（UTC Z 原样保留）✓ |
| output_path | `evidence/task-002-integration.log` | 非空，230 行 ✓ |

environment/note 陈述与日志印证：

- 「服务器工作克隆干净检出 ff807f2」：日志 git 行 `ff807f29de8e1b2f01a5e876229ef2f408dbdc4d（工作区干净）` ✓；
- 「Android 代码零改动」：A 项 diff 实证 ✓；
- 「服务器干净树复算一致」：此句原无法从日志自证（日志无摘要计算行）——本轮审查员在一次性克隆干净树上独立复算，三项摘要逐字一致，声明属实 ✓；
- 「构建真的执行而非全部 UP-TO-DATE」：`37 actionable tasks: 3 executed, 34 up-to-date`，3 个 executed 即三个测试任务（`:test-api:test` L63、`:test-api:integrationTest` L137、`:app:testDebugUnitTest` L205，均无 UP-TO-DATE 后缀，测试任务不进缓存）✓；
- 三组 JUnit：单元 36 + 集成 14 + 应用单元 4，全部失败 0 跳过 0 ✓；写入增量 `{"patients":7,"families":1,"memberships":1}` 与期望一致 ✓；`RESULT PASS` ✓。

### 独立复跑（服务器一次性克隆，detach ff807f2）

前置核对：`/opt/family-health` main = `ff807f2` 且干净；`df -h /home` 可用 2.9G ≥ 2.0G。流程按任务书执行：clone → detach → porcelain 0 行 → `tests/integration` npm ci → `services/api` npm ci + `npm run build`（gen-contract 重新生成 21 操作、tsc 编译，退出码 0；重新生成的 `contract.generated.json` 与提交版逐字节一致，`git diff` 为空）→ 显式环境跑运行器。

**RUNNER_EXIT=0**；结构化比对与绑定日志一致：行数 230=230；git 行 commit 同为 `ff807f29…`；三组 JUnit 36/14/4、失败 0 跳过 0（两侧一致）；写入增量一致；`RESULT PASS` 一致。允许差异仅：头部 repo/时间戳、PG 临时目录/端口/PID/时间戳、Gradle 耗时（20s vs 22s）与缓存计数（17 executed/20 from-cache vs 3 executed/34 up-to-date——fresh 克隆经共享构建缓存恢复，测试任务仍逐个实跑）。一处说明：复跑日志 git 行尾注「含未提交改动」，经服务器核实唯一未跟踪文件是重定向日志 `rev8-run.log` 本身，`git diff` 为空、无任何受跟踪文件被改——与绑定日志的「工作区干净」不矛盾，已在审查日志中写明。

服务端含 TASK-004 全部新代码（`review.ts` 等，`d7a2111` 是 `ff807f2` 的祖先；HEAD 与 `ff807f2` 代码零差异）下 Android 集成通过 ✓。

**C 结论：重绑证据真实、新鲜、无夹带；独立复跑全绿且结构化一致。**

## D. done 门槛核验 — 满足

门禁代码（`tools/check_specs.py`）done 态要求：前置任务 done（L371）、切片 ready 且就绪记录绑当前 SPEC+TASKDEF（L372/L347-348）、blocking decisions adopted（L373）、in_progress/done 挂上的证据必须新鲜且归属本任务（L374-377）、done 时 required_evidence 两层齐备（L378-381）且 cases ⊆ integration/device 证据 cases 并集（L382-383）。逐条现状：

| 门槛 | 现状 | 判定 |
| --- | --- | --- |
| TASK-001 done | `status = done` | ✓ |
| SLC-001 ready | `status = ready`；`reviews/001-slice-readiness.json` spec_digest=`23993a92…`、task_definitions_digest=`bddf222b…`、verdict=ready、slice=SLC-001 | ✓ |
| blocking adopted | DEC-006/DEC-008 均 adopted | ✓ |
| integration 层 | `task-002-integration.json` 绑当前 SPEC+CODE，C 项全过 | ✓ |
| independent_review 层 | 换绑后 `task-002-review-8.json`（绑 `23993a92…`/`2cab66ef…`，verdict ready，无 open blocking） | ✓（换绑后） |
| cases ⊆ 运行证据 | `[AC-003,004,005]` ⊆ integration cases | ✓ |

一次性副本模拟（`/tmp/fh-rev-t2`，已删，主仓库未动）：

- 基线（0 改动）：恰 1 条 FAIL「TASK-002 证据规约快照过期」——预期中间态；
- **情景一（换新记录 + 翻 done）：`check_specs.py` PASS 0 FAIL；`unittest discover` 36/36 OK（60.6s）**；
- 情景二（只换记录，仍 in_progress）：PASS 0 FAIL；
- 情景三（只翻 done，不换记录）：仍报「证据规约快照过期」，EXIT=1（done 态 evidence() 走两遍，同一错误打印两次）。

**D 结论：在本轮审查记录换新之后，done 门槛全部满足；只翻 done 不换记录会被门禁响亮拒绝（控制组证实门禁有效）。**

## E. 「不冒充」核对 — 通过（三处已知未同步 + 清单三处，均非阻断）

- AC 状态：45/45 `specified`，AC-403/404/401 保持 specified；门禁只有在 AC 标 `verified` 时才要求验收证据，翻 done 不改变任何 AC 状态。
- 无文档把 TASK-002 的 done 说成设备验收通过：runbook `:12` 明写「第八轮独立审查后转 done；状态以 specs/tasks.json 为准」且设备证据归 `task-007-device.json`；changes/008 明写「设备验收义务不取消、只改归属与时机」；切片 001 写明新门槛；TASK-007 note 承诺「环境就绪后…复验 IR2-18」。
- 已知三处（主代理随翻 done 同提交回改，不作为本轮 finding）均核实存在：`evidence/README.md:13`（「进行中…device 层仍缺」+ 绑旧 SPEC `6f0bffd4…` 表述）、runbook §2 状态行 `:63`（「in_progress…只缺 device 层」）、runbook `:357`（「TASK-002 已按…收口」超前，IR8R-03）。
- 除三处之外的待同步清单（非阻断，建议同批回改，见 findings IR8A-01/02/03）：runbook `:11` CHG-006 更新块的 `task-002-device.json` 指令、runbook §2 设备运行器相关行（`:65` 入口/`:66` 用例/`:68` 报告）、`tests/android/README.md:3` 运行器归属。
- DEC-022「设备用例随功能任务写入 tests/android/device 并在 JVM 排练」与 `tests/android/README.md` 描述相符：同一份 `device/` 用例原样跑 Robolectric、连真实 services/api、写入增量照常核对、排练报告不进 evidence ✓；`tests/android/device/src/…/Slice001DeviceTest.kt` 4 个 @Test 在库。附一条观察（不立 finding）：TASK-007 note 与 runbook `:66` 的「用例名沿用 `ac401_*`」是宽松说法——实际 4 个用例名为 `ac003_ac004_*`、`ac005_*`×2、`ac401_*`×1，指「命名承自 ac401 时代」；TASK-007 执行时以实际用例名为准即可。

## F. 累计 findings

### 上轮（第七轮）逐条状态

resolved/closed 项（23 条：IR2-01/02/03/04/06/08/09/10/12/13/14/15/16/17、IR5A-01/02/03/04、IR6A-01/02、IR7A-01/02/03）：范围零改动（A 项）核实维持原状态，其中 IR7A-01/02/03 已在 `439bc8f`/`cff7ebc` 收口处理属实（README/runbook 已核对）。

本轮复核的 open 项（6 条，均 info、非阻断）：

| id | 本轮状态 | 依据 |
| --- | --- | --- |
| IR2-05 | open 维持 | 未来出生日期本地/服务端 reason 差异：Android 代码零改动，接受为边界 |
| IR2-07 | open 维持 | 非法 ID 本地快速失败 vs 服务端 404：同上，有意设计 |
| IR2-11 | open 维持 | 编译 UP-TO-DATE：本轮绑定日志与独立复跑均证实三个测试任务逐轮实跑（不进缓存），维持「接受」 |
| IR2-18 | open，**建议移交 TASK-007 归档** | 亮屏/锁屏前置只经读码推演：设备验收义务已随 CHG-008 移交 TASK-007，其 note 已明文承诺「复验 IR2-18」。建议主代理在 review-8 记录把该项 disposition 改为「移交 TASK-007（其 note 承接复验）」并闭环，避免 done 任务台账挂着指向已移交义务的待验项；IR2-19/20 同理由 TASK-007 范围（allowed_paths 含 `tests/android/`）自然承接 |
| IR2-19 | open 维持 | pm path 归因精度：运行器零触碰，挂起到下次触碰（届时在 TASK-007 范围内发生） |
| IR2-20 | open 维持 | 退出码 6/1 无 RESULT FAIL 行：同 IR2-19 |

### 本轮新增

| id | severity | blocking | status | title | detail | recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| IR8A-01 | info | no | open | runbook `:11` CHG-006 更新块仍把 `evidence/task-002-device.json` 写为现行指令，且位于 `:12` 免责句之前 | `:12` 免责句只写「下文凡写…」，字面覆盖不到其上方 `:11` 的「写成 task-002-device.json 时 cases 必须是 ["AC-403"]」 | 随收口在 `:11` 块内加一句「CHG-008 起移交 TASK-007，见下条」或把免责句改为「上文/下文」 |
| IR8A-02 | info | no | open | runbook §2 现状速查的设备运行器相关行未随 CHG-008 标注归属 | `:65` 入口、`:66` 用例（列 AC-403）、`:68` 报告仍以 TASK-002 现状框架呈现；`:12` 免责句只点名 §1 路线表与 §7 对照表，未覆盖 §2 | 随已知三处同批刷新 §2 时给这三行补 TASK-007 归属或把 §2 纳入免责句 |
| IR8A-03 | info | no | open | `tests/android/README.md:3` 「TASK-002 的测试与证据运行器」未提 TASK-007 复用 | 同一运行器同时服务 TASK-007 的 device 证据（`:17`/`:37` 已澄清归属，`:3` 属轻微滞后） | 加半句「设备证据自 CHG-008 起经 TASK-007 出具」 |

无阻断 finding。IR2 台账不新增长期项（IR2-18 的移交是归档建议，不是新项）。

## 结论

- **verdict: TASK-002 = ready**
- **done 门槛：满足** —— 前置 TASK-001 done、SLC-001 ready 且就绪记录绑当前 SPEC/TASKDEF、阻断决策 adopted、integration 与 independent_review（换绑后）两层证据均绑当前摘要、cases 全部有运行证据覆盖；一次性副本三情景模拟证实：换绑+done → 0 FAIL 且 36/36，只换绑 → 0 FAIL，只 done → 响亮 FAIL。定义变化（去 AC-403、去 device 门槛）经独立判断落在用户选项 2 的授权范围内，AC-403 义务完整移交 TASK-007，无其他门槛被放宽，证据真实且经服务器独立复跑一致。主代理可执行收口（换 review-8 记录、翻 done、刷新 baseline-check 为 EV-SPEC-009、回改 E 项清单文档），收口后门禁应 0 FAIL。
- 命令与输出汇总：`evidence/task-002-review-8.log`
- findings：阻断 0 / 非阻断 3（IR8A-01/02/03，均 info、纯文档）
- 服务器：已复跑（RUNNER_EXIT=0，结构化比对一致）；一次性克隆已删、磁盘恢复 2.9G；`/home/fhdev/fh-android-work` 与 `/opt/family-health` 未触碰；本机副本 `/tmp/fh-rev-t2` 与临时日志已删
