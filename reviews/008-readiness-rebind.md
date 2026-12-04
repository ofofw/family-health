# CHG-008 切片就绪复核：SLC-001 与 SLC-002 就绪记录重绑（含任务定义变化审查）

- 审查员：独立审查子代理 claude-sonnet-5-5（Claude Code），独立于实现代理（主代理），只读审查。
- 日期：2026-12-05。命令与输出汇总：`evidence/slc-readiness-review-chg008.log`。
- 所审 HEAD：`b9b27a0f669d3aa70ab69e88a86fa6e8bcddf823`（受跟踪文件零改动）。本批三提交：`c55a2ea`（规约批次）→ `ff807f2`（实现，仅测试）→ `b9b27a0`（证据重绑）。
- 三项摘要（`tools/check_specs.py` 实算）：
  - SPEC = `23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416`（旧 `6f0bffd4…`）
  - TASKDEF = `bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d`（旧 `762973e9…`）
  - CODE：TASK-001/003/004 = `0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9`（旧 `1b8ab15c…`，只因新增测试而变）；TASK-002/005/006/007/008 = `2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`（未变）
- 结论先行：**SLC-001 `verdict: rebind_ready`；SLC-002 `verdict: rebind_ready`**。0 阻断 / 7 非阻断（IR8R-01~07）。任务定义变化（TASK-002/005/006 去 device 门槛、新增 TASK-007/008、AC-404、DEC-022）落在用户所选「改规约」选项的合理范围内，未放宽任何其他门槛，未触碰 AGENTS.md 规则 2 红线。

## 1. 授权背景独立评估

### (a) 主代理的延伸是否越权、是否借机放宽别的门槛、新任务定义是否自洽

**结论：延伸在授权范围内，未越权，未放宽别的门槛。**

- 逐字段对照 `git diff 829e02a c55a2ea -- specs/tasks.json`：TASK-002/005/006 三者的定义字段中，只有 `cases`（仅 TASK-002 去掉 AC-403）、`required_evidence`（仅去掉 `device` 一项）、`note`（追加说明）变化；`id/title/slice/status/blocking_decisions/requirements/allowed_paths/depends_on/evidence` 全部零变化。TASK-005/006 的 `required_evidence` 从 `[integration, device, independent_review]` 变为 `[integration, independent_review]`——确实只去掉了 device，integration 与 independent_review 两层保留，未降级。
- 延伸的实质：用户选项 2 的内容是「Android 设备验收与功能任务解绑，Android 侧先推进」。若只对 TASK-002 执行而把 TASK-005/006 留在旧口径上，TASK-005 在自己的 done 门槛上会撞到同一外部条件（无模拟器环境），与用户「先推进」的意图直接矛盾；且 SLC-002 此前没有任何模拟器验收用例（AC-119/120 只写「设备验收口径按 DEC-011」），不解绑则解绑口径在 SLC-002 上无从落地。把同一口径推广到同一切片的后续 Android 任务、并为其新立 AC-404/TASK-008，是选项 2 语义的完整执行而非另开口径。主代理未把该步悄悄做过：DEC-022 明写「由主代理按同一依据执行并在此记录」，并附回退路径（恢复设备门槛须用户确认）。
- 未借机放宽其他门槛的证据：AC-403 原文未动（acceptance.json 的 diff 不含 AC-403）；AC-119/120 的 then 只改设备验收归属短语，功能验收义务原样保留；TASK-005/006 的 `blocking_decisions` 仍含 DEC-011（设备用例编写仍受其约束）；`specs/workflow.md` 的「可试用或发布」门槛条款本批未改；证据五层次与「不同层不能替代」未动。
- 新任务定义自洽性：TASK-007（SLC-001，cases=[AC-403]，required=[device, independent_review]，deps=[TASK-002]，blocked，allowed_paths 同 TASK-002）与 TASK-008（SLC-002，cases=[AC-404]，required 同款，deps=[TASK-005, TASK-006]，blocked）——依赖方向正确（设备用例随功能任务产出，验收任务在其后）；`requirements=[RQ-001, RQ-014]` 与 AC-403/404 的 requirements 一致；`blocking_decisions=[DEC-006, DEC-008, DEC-011]` 合理（TASK-007 比原 TASK-002 多出 DEC-011，是把模拟器证据口径落到执行任务上，属收紧而非放宽）；状态 blocked 与「需要外部条件时标 blocked、不阻塞不依赖它的任务」（workflow.md）一致。
- 归属同构性：AC-404.slice=SLC-005 且登记在 SLC-005.cases，执行任务 TASK-008.slice=SLC-002——与 CHG-006 的 AC-403（SLC-005）/TASK-002（SLC-001）先例逐字段同构，SLC-005.cases 是发布前设备验收的登记处而非执行切片，无归属矛盾。

### (b) 是否触碰 AGENTS.md 规则 2 红线（共同可见、删除语义、外部付费、首版范围）

**结论：未触碰。设备验收义务一项不少。**

- 共同可见/删除语义/外部付费/首版范围：两个规约提交与重绑提交的 diff 中无任何相关内容变化（无 RQ/INV/契约语义改动，openapi.json 未改）；changes/008 的同一断言与 diff 相符。
- AC-403 原文未动，仍为 specified，现由 TASK-007 承担（required_evidence 含 device + independent_review，非降格为 note 或备注）。
- AC-119/120 的设备验收义务：then 由「设备验收口径按 DEC-011」改为「设备验收按 DEC-011 口径独立为 AC-404，由设备验收任务执行（DEC-022）」——义务从功能任务内隐含改为独立用例 + 独立任务显式承担，AC-404 已登记 SLC-005.cases、TASK-008 已建档。义务保留且更显性。
- AC-401 原文未动，仍是 SLC-005 发布门槛：`specs/workflow.md`「可试用或发布：该范围…设备…验收完成」条款未改，DEC-011 修订说明与 DEC-022 均重申「真机 AC-401 仍是 SLC-005 发布门槛，不以模拟器证据替代」。模拟器证据仍只支撑写明模拟器的用例（AC-403/404），「不同层不能替代」未动。

### (c)「选项原文未逐字入档」的严重度

**结论：info / 低危，非阻断。**

事实：用户回复为「2」，三个选项的文字与「选定改规约让 Android 侧先推进」的转述入了 `changes/008` 与 DEC-022，但用户的原话未逐字存档。评估：选项清单短、三个选项内容已全文转述、日期明确、转述与任务书描述的事实一致，且 DEC-022 附带回退条款（「恢复设备层为功能任务完成门槛须用户确认」），用户行使回退即等于对转述的最终校验。AGENTS.md 规则 2 要求「依据实际用户授权」——授权事实存在且无争议，争议仅在措辞精度，不构成硬规则违反。建议（IR8R-04）：今后用户级决策入档时尽量逐字引用原话，或在收口时请用户对转述做一次确认。

## 2. A–H 逐项核对

| 项 | 内容 | 结果 |
|---|---|---|
| A | 规约批次逐文件核对 | **通过**。`c55a2ea` 恰好改 9 个文件，与 changes/008 列举一致；`specs/contracts/openapi.json`、`services/`、`tools/` 本体零改动；`ff807f2` 仅动 4 个文件（3 个集成测试 + tests/android/README.md）；`b9b27a0` 仅动 evidence/reviews/tasks.json(note)。在 `/tmp/fh-clean` 重建后 `git diff --exit-code src/http/contract.generated.json` 通过（退出码 0），`sourceSha256=4053883bcf0c…` 与证据 note 一致。 |
| B | 新增/修改条目内部一致性 | **通过，无内部硬矛盾**。AC-404 与 AC-403 逐字段对照仅 id/title/given/when 不同（given 多「家庭已有带识别候选的资料」，when 换成 SLC-002 两条流程），`then` 逐字同款（三模式通过无跳过、来源标注、不冒充 AC-401）。AC-119 的「失败项可重试」与 AC-120 的「逐条确认、更正或驳回」在 AC-404 的 when 均有落点（「含失败项重试」「待核对列表的逐条确认、更正、驳回」）；AC-119 的「中途断网恢复」「不重复」未逐字出现，但 AC-404 的 then 是设备可读性验收而非 AC-119/120 语义重验（语义验收仍在 TASK-005/006 的 integration 层），见 IR8R-07。幂等重放新句 ↔ openapi 顶层 `x-idempotency`（scope/authorizationBeforeReplay/deletion）↔ 实现：`claimIdempotency` 墓碑→404、completed 同指纹回放；review.ts 五处理器均 requireMembership→占键→（重放分支查可见性：`getVisibleDocument`/`getVisibleObservation` 无 status 过滤，回收站在场即回放；已清除→404）→ fresh 才锁对象（占键先于锁定，与代码头注释一致）；`restoreDocument` 重放经 `getVisibleDocument`（含回收站）符合 CHG-007 口径；`replaySaved`（completeUpload）`!d || d.status!=='active'` → 404 是明文例外的落实；`purge.ts` 同事务把资料级键墓碑化（只留键与指纹、清载荷）。与 AC-114/117/118 及 DEC-021 边界无冲突。DEC-022 ↔ tasks.json ↔ workflow.md ↔ 两切片首尾段 ↔ DEC-011 修订说明措辞一致；全树 grep 未发现仍声称「device 层是 TASK-002 完成门槛」的规约条目（tasks.json 历史备注已标「仅作追溯」）。 |
| C | 重绑后运行证据 | **通过**。审查员在 `/tmp/fh-clean` 独立复跑：`npm run build && npm run test:contract && npm run test:integration` 退出码 0，契约 4/4、集成 43/43（slc001 15 + slc002 12 + slc002-review 16）。逐用例标题与 `evidence/task-001-contract.log`（4 条）、`task-001-integration.log`（43 条）集合完全一致；`task-003/004-integration.log` 与 task-001 逐字相同（同一次运行的声称属实）；`evidence − run` 差集为空。三条新用例名实相符（见 evidence log §4）。`task-002-integration.log` 头部 `repo=/home/fhdev/fh-android-work`、`git ff807f2（工作区干净）`，36+14+4、失败 0 跳过 0、写入增量与期望一致、RESULT PASS；pg 时间戳与 JSON `2026-12-04T16:36:28.212Z` 互证；「服务器工作克隆干净检出」的表述与日志形态吻合，无本机/服务器冒充痕迹。 |
| D | 证据记录核对 | **通过（一处文字缺陷记 IR8R-01）**。七份 contract/integration JSON 的 `spec_digest` 全部指向 `23993a92…`，`code_digest` 与实算一致（TASK-002 仍 `2cab66ef…`），`exit_code=0`、`output_path`、`environment`（本机干净检出 / 服务器工作克隆各如其分）、`note` 末段与日志及复跑结果一致；`cases` 字段正确（task-001-integration 列 AC-001~014，task-002 列 AC-003/004/005）。四份独立审查记录仍绑旧 SPEC（成因见 F），与「待换新」的中间态声明一致。缺陷：TASK-004 note 的 CHG-008 句含未展开占位符 `{spec[:8]}…` / `{code13[:8]}…`（IR8R-01）。 |
| E | 就绪记录 | **通过**。两份就绪记录的 `spec_digest`=`23993a92…`、`task_definitions_digest`=`bddf222b…` 均指向新摘要；history 各追加一条主代理 rebind 条目（verdict=rebind，2026-12-05T00:40:02+08:00），其陈述逐项核实属实（SLC-001「契约四操作与行为条款逐字节未变」——openapi.json 与切片行为段确实未动；SLC-002 对重放明文化、AC-404、任务清单的概括与 diff 一致）；「独立复核结论见下一条」指向的条目即本复核，收口时由主代理补记，属预期中间态。findings 无 open 阻断项（SDD-F01/02/03、IR2-01、IR3-01、IR4-01 均 resolved）；IR7R-01 resolved（占位符已修）、IR7R-02 closed（timestamp 口径接受）、IR7R-03 resolved（EV-SPEC-007 已跑）、IR7R-04 resolved（done: 前缀已改）——上轮四项全部有交代，其中 IR7R-01 的缺陷类在本批复发（IR8R-01）。 |
| F | 门禁与检查器自测 | **通过（中间态恰为该剩的）**。仓库内只读 `check_specs.py`：13 条 FAIL，类型只有「证据规约快照过期」「缺当前代码证据」两类，分布恰为 TASK-001/003/004 各 2+2、TASK-002 1 条，成因即四份独立审查记录（task-001-review-10/003-review-3/004-review-2/002-review-7）绑旧摘要（前三个还绑旧 CODE）。`unittest discover -s tools/tests`：36 项中 1 项失败（test_baseline）。**与任务书预期（2 项失败）差一项**：在副本 checkout `c55a2ea`（换绑前）实测两用例确实双双失败（含「SLC-002 任务定义已变化，就绪审查过期」）——第二项失败源于就绪记录过期，而 `b9b27a0` 已把就绪记录换绑，故该项转绿；任务书预期写的是换绑前状态（IR8R-05）。副本模拟换新：四份审查记录 spec_digest→新 SPEC、code_digest→当前值后，`check_specs.py` 0 FAIL（PASS，退出码 0）、unittest 36/36 OK——中间态之外无任何隐藏问题。 |
| G | 非规约文档 | **基本到位，两处滞后（IR8R-02/03）**。`changes/008` 各节陈述与 diff 逐条相符（原行为/新行为、需要重验的证据清单均属实；「进行中」两节如实标注）。`docs/device-emulator-runbook.md` §0 新增 2026-12-04 更新、§7 带回处理与 §8-2 收口条目均改指 TASK-007/`task-007-device.json`。但 `tests/android/README.md:37` 仍写「AC-403…是 TASK-002 的 device 证据口径」（同文件 :17 已改，:37 漏改）；runbook §0/§8-2 写「TASK-002 已按新门槛收口」——当前状态仍是 in_progress（待第八轮审查后转 done），表述超前于现状；§1/§7 的历史状态行（「保持 in_progress」「只缺 device 层」）仅受 §0 概括性指引部分覆盖。 |
| H | JSON 落盘格式 | **通过**。本批 13 份改动 JSON（specs 4、evidence 7、reviews 2）逐一比对 `json.dumps(indent=2, ensure_ascii=False)+'\n'`，全部合规。 |

## 3. Findings

| id | severity | blocking | status | title | detail | recommendation |
|---|---|---|---|---|---|---|
| IR8R-01 | medium | false | open | TASK-004 note 含未展开模板占位符，IR7R-01 缺陷类复发 | `specs/tasks.json` TASK-004 note 的 CHG-008 句写作「重绑到 SPEC {spec[:8]}… / CODE {code13[:8]}…」——重绑脚本的 f-string/模板未渲染即落盘。信息在 evidence JSON 中齐全、绑定与门禁不受影响（note 属运行态），但这是 CHG-007 轮 IR7R-01（TASK-003 同类占位符，已修）的同类复发，说明重绑流程缺一道自检。 | 收口提交前改为具体前缀（SPEC `23993a92…` / CODE `0ffddea6…`）；给重绑步骤加一道落盘前检查（grep note 中的 `{`/占位符样式，命中即拒绝）。 |
| IR8R-02 | low | false | open | tests/android/README.md:37 仍把 AC-403 说成 TASK-002 的 device 证据口径 | 同文件 :17 已按 DEC-022 改为「由设备验收任务 TASK-007 承担」，:37（排练说明段）保留旧句「AC-403…是 TASK-002 的 device 证据口径」。`.md` 不进代码摘要、不影响门禁与摘要，但与 changes/008「归属同步到位」的声称不符。 | 收口提交顺手改 :37 为 TASK-007 口径，或在该句后加「（CHG-008 起见 :17 与 §0 更新）」指针。 |
| IR8R-03 | low | false | open | runbook 状态表述超前/历史行覆盖不全 | runbook §0 更新与 §8-2 写「TASK-002 已按新门槛收口」——当前 TASK-002 仍 in_progress（第八轮独立审查待出后才转 done）；§1 对照表「保持 in_progress」、§7 表「TASK-002 状态 in_progress；只缺 device 层」等历史行仅受 §0「下文凡写『TASK-002 设备证据』…按此理解」部分覆盖（该指引只点名设备证据与 task-002-device.json，不覆盖状态表述）。 | TASK-002 转 done 后统一回改；或把 §0 指引扩为「凡涉 TASK-002 状态与设备证据的历史行均按 CHG-008 后口径理解」。 |
| IR8R-04 | info | false | open | 用户选项原文未逐字入档 | 用户 2026-12-04 的回复是「2」，选项文字与「选定改规约让 Android 侧先推进」的转述在 changes/008 与 DEC-022，用户原话未逐字存档。选项清单短、转述与事实一致、DEC-022 附回退条款，风险低，不构成硬规则违反。 | 今后用户级决策入档尽量逐字引用（含选项原文与用户回复原样）；至少在收口时请用户对转述做一次显式确认并把确认记入 changes。 |
| IR8R-05 | info | false | closed | 任务书自测预期滞后：实际 1 项失败而非 2 项 | 任务书 F 节预期「36 项中 2 项失败」；`b9b27a0` 实测仅 test_baseline 失败。副本实测证实：换绑前（c55a2ea）test_baseline 与 test_task_status_evidence_note_change_keeps_digest_and_review 双双失败（就绪记录过期所致），b9b27a0 已换绑就绪记录故后者转绿。预期滞后于重绑，非仓库缺陷；模拟换新后 0 FAIL + 36/36 与任务书一致。 | 无需动作；下轮任务书按「换绑后=1 项失败、模拟后=0」书写。 |
| IR8R-06 | info | false | open | baseline-check 未按 EV-SPEC-009 重跑；evidence/README:21 陈旧 | changes/008 计划的 `evidence/baseline-check.*` 重跑（EV-SPEC-009、归档 baseline-check-008）尚未发生：现行 baseline-check.json=EV-SPEC-008 绑旧摘要 `6f0bffd4…`。属收口待办（与历轮「收口时重跑」节奏一致），当前门禁不校验该文件故不计入 13 FAIL。另 evidence/README.md:21 仍写「EV-SPEC-006，digest f0a03e04…」，与文件实际（EV-SPEC-008、6f0bffd4…）不符——系 829e02a 起既有的漂移，非本批引入。 | 收口时重跑 EV-SPEC-009、归档 baseline-check-008，并同步 README 该段（把「本轮实际规约检查记录」的 id 与 digest 一起更新）。 |
| IR8R-07 | info | false | closed | 重放读法两处措辞属契约同款简写，非矛盾 | (1) 切片新句「对象被清除时其键记录一并清除」与 purge.ts 的实际行为（墓碑化：留键与指纹、清载荷，非删行）之间是措辞简写——契约 `x-idempotency.deletion` 用同一简写并紧接「墓碑只留键与请求指纹」；可观察语义（同键 404、不得重建）与实现完全一致，墓碑恰是「不得重建」的保证。(2) AC-404 的 when 未逐字含 AC-119 的「中途断网恢复」「不重复」，但 AC-404 的 then 是设备可读性验收（三模式通过+来源标注），语义验收仍归 TASK-005/006 的 integration 层，无归属矛盾。 | 无需动作；下次触碰相关文本时可把「一并清除」补齐为「清除响应载荷、留墓碑」以防第三方误读。 |

**汇总：0 阻断 / 7 非阻断（medium 1、low 2、info 4）。**

## 4. Verdict

- **SLC-001：`rebind_ready`** —— 就绪记录已绑新 SPEC/TASKDEF；任务定义变化（TASK-002 去 device、新增 TASK-007）经逐字段核对属授权范围内的合理变化，无其他门槛被放宽；重绑证据（契约 4/4、集成 43/43）经独立复跑一致；AC-403 原文与 TASK-007 承接链条完整。
- **SLC-002：`rebind_ready`** —— 就绪记录已绑新 SPEC/TASKDEF；幂等重放明文化与契约、实现、新用例三方一致；AC-404/TASK-008 与 AC-403/TASK-002 先例同构；重绑证据经独立复跑一致。
- 两份就绪记录 history 的「独立复核结论见下一条」在本复核通过后由主代理补记；随后按 changes/008 完成四份任务审查记录换新（模拟已验证门禁归零）、TASK-002 转 done、EV-SPEC-009 重跑与文档顺手项（IR8R-01~03、06）。

## 5. 边界与限制

- 只读审查；变红/模拟实验在一次性副本 `/tmp/fh-rev-r8`（实验后已删除）；未运行 Gradle/Android；未复核服务器侧 TASK-002 运行（只做日志形态与内部一致性核对，其 integration 层已由服务器第七轮审查与历次复跑背书）；未重审 SLC-001/002 基线语义与完整 OpenAPI 合规；规约检查器不判定日志语义真实与业务正确，本复核对此的核验以读码+独立复跑为限。
