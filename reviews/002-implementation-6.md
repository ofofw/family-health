# TASK-002 实现独立审查（第六轮增量复核，reviews/002-implementation-6.md）

## ① 头部

- 审查员：claude-sonnet-5-5（独立审查代理，独立于实现代理与就绪审查员）。
- 日期：2026-12-03。
- 被审提交：`0fa77dfa3e2cf6f28027a9e7242acba5a663a1ea`（本机 HEAD；第五轮所审 `74fada0` 之后仅此 1 笔提交，触及 TASK-002 allowed_paths 的只有 `tests/android/README.md` 与 `tests/android/run-device.mjs` 两个文件）。工作区含主代理已重绑、尚未提交的 `changes/006`、`evidence/`、`reviews/`、`specs/tasks.json`、`reviews/001-slice-readiness.json`——均属审查对象。
- 三项摘要（本机 `tools/check_specs.py` 复算，与服务器一次性克隆复算、任务书三值逐字一致）：
  - SPEC_SHA256 = `f0a03e04a2a8076d9c808a7d0cb9baaa0355f3abd4ba1a351c31f0f5cdb9bc15`
  - TASK_DEFINITIONS_SHA256 = `762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd`
  - TASK-002 范围 CODE = `2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`（较第五轮 `4bad894f…` 变化仅因上述两文件：run-device.mjs 的 try/catch 包裹 + README 三处措辞；`apps/android` 与 `run-integration.mjs` 在 74fada0..0fa77df 零改动，diff 为空）
- 审查范围：(1) 74fada0..HEAD 的 diff 逐行审查（两文件，`git diff --stat` 确认范围收敛）+ IR5A-01 修复的假 adb 演练五次（P1/P3′/P3″/P4′/P5）；(2) IR5A-04 README 改写与运行器行为、AC-403/AC-401 原文、runbook 的一致性；(3) IR5A-03 措辞核实；(4) 工作区重绑的 `evidence/task-002-integration.{json,log}` 假 PASS 检查（服务器一次性克隆独立复跑 + 结构化比对）；(5) 既有 open 项状态核对；(6) 退出码契约与 `--continue` 回归。
- 服务器路径：一次性克隆 `/home/fhdev/fh-rev6`（自 `/opt/family-health` 裸库克隆、顶端即 0fa77df、克隆后 `status --porcelain` 0 行、复跑后仍 0 行；审查结束已删除，磁盘回到 3.3G 可用；仅保留日志 `fhdev@1.15.62.20:~/fh-rev6-integration.log`，230 行 / 11754 字节）。`~/fh-android-work`（wip=0fa77df、status 0 行）全程只读核对、未被触碰；`/opt/family-health`、`~/.gradle`、`/opt` 未触碰；无遗留 gradle 进程。

## ② 实际执行的命令与关键输出

### 本机（1 CPU，无 Java/Android SDK/adb，未跑真 Gradle；演练脚本与状态全在 /tmp/fhr6，仓库零写入）

| 命令 | 结果 |
| --- | --- |
| `git rev-parse HEAD` / `git status --porcelain` | HEAD=0fa77df；17 条改动/未跟踪条目，全为主代理重绑文件 + 既有审查产物，与第五轮报告描述吻合 |
| `git diff 74fada0 HEAD --stat` | 仅 `tests/android/README.md`（16 行）与 `tests/android/run-device.mjs`（7 行）；`git diff 74fada0 HEAD -- apps/android` 输出 0 行 |
| `python3 tools/check_specs.py --digest` / `--task-digest` / `--code-digest TASK-002` | 三值与头部一致；CODE 与工作区 `evidence/task-002-integration.json` 的 `code_digest` 逐字一致 |
| `python3 tools/check_specs.py`（全量，退出码正确捕获） | EXIT=1，恰好 2 行 FAIL：`TASK-002 证据规约快照过期`、`TASK-002 缺当前代码证据`——即第四轮 review 记录待本轮替换的预期对（TASK-001 对已随 review-7 消失）；与 changes/006 收口记录「只剩两项待新轮次替换」演进一致 |
| `git diff changes/006…`（工作区 vs HEAD） | 主代理收口更新：IR6-01 表述更正、证据链、触及文件清单、快照段（f0a03e04/762973e9/8f7c3ca3/4bad894f/827ee690@74fada0）、IR5A-03 措辞修正；另见 ⑥收口清单两处 74fada0 期残留 |
| 证据 JSON 逐字段核对 | `spec_digest`/`code_digest` = 本机复算值；`exit_code=0`；`timestamp 2026-12-03T09:08:19.106Z` 与绑定日志第 3 行同毫秒；`cases=["AC-003","AC-004","AC-005"]`（AC-403 未越权声称）；`output_path` 实存 230 行、RESULT PASS 在第 222 行；note 追加了 0fa77df 重绑段（含「工作克隆干净检出」与第五轮复跑记录） |
| 绑定日志关键行 | `repo: /home/fhdev/fh-android-work`（第 1 行）、`git: 0fa77df…（工作区干净）`（第 4 行）、单元 36 / 集成 14 / 应用单元 4（218–220 行）、写入增量 `{"patients":7,"families":1,"memberships":1}` 与期望一致（221 行）、`RESULT PASS`（222 行）；凭证模式扫描 0 命中 |
| AC-401/AC-403 原文核对（`specs/acceptance.json`） | AC-401「真机完成查档和返回…未安装应用不能声称真机通过」一字未动、status=specified；AC-403 given 钉模拟器版本/镜像/AVD、then 要求三模式全过无跳过 + 证据标明来源（AVD 配置/系统指纹/有无 KVM）+「模拟器证据只支撑本条，不冒充 AC-401 真机」；`specs/tasks.json` TASK-002 status=in_progress、cases=["AC-003","AC-004","AC-005","AC-403"] |
| `specs/decisions.json` | DEC-011 adopted（用户 2026-12-03 选定提案 A）、DEC-021 adopted（IR2-06 关闭口径）——README 新措辞引用的两个决策均在位 |
| 假 adb / 假 gradle 演练 ×5（P1、P3′、P3″、P4′、P5） | 见④；第一轮 P1 因本审查员假 adb 缺 `wm dismiss-keyguard` 支持而以退出 6 收场（运行器行为反而正确），修假 adb 后重跑；演练前后 `git status --porcelain` 逐行一致（产物全在 gitignore 的 build 目录与 /tmp/fhr6） |

### 服务器（root 登录、以 fhdev 运行；一次只跑一个 Gradle，全程共 1 次）

| 命令 | 结果 |
| --- | --- |
| 勘察 | 磁盘 3.3G 可用；`/opt/family-health` 顶端 0fa77df；`~/fh-android-work` HEAD=0fa77df、status 0 行；无 gradle 进程；python3 3.11.6、node v24.22.3 |
| `git clone /opt/family-health → ~/fh-rev6` + `checkout 0fa77df` | HEAD=0fa77df，克隆后 status 0 行 |
| 克隆上 `--digest` / `--task-digest` / `--code-digest TASK-002` | 三值与本机、任务书逐字一致（干净树复算） |
| `npm ci`（services/api、tests/integration）+ `npm run build` | 全部 EXIT=0；构建输出 `contract.generated.json: 21 operations` |
| `node tests/android/run-integration.mjs`（JAVA_HOME=/opt/jdk-17、ANDROID_HOME/ROOT=/opt/android-sdk） | **EXIT=0**；`git: 0fa77df…（工作区干净）`；BUILD SUCCESSFUL in 20s；单元 36 + 集成 14 + 应用单元 4，失败 0 跳过 0；写入增量 `{"patients":7,"families":1,"memberships":1}` 与期望一致；`RESULT PASS`（222 行）；230 行；跑后克隆 status 仍 0 行 |
| 与被审证据 log 结构化比对 | 两侧 230/230 行；`grep -E 'PASSED$\|FAILED$\|SKIPPED$\|^\[junit\]\|^\[db\]\|^RESULT'` 过滤后 diff **完全一致**；PASSED 行 54/54；其余差异全部为易变类（repo 路径 fh-rev6↔fh-android-work、pg 随机目录/端口/PID/时间戳、Gradle FROM-CACHE↔UP-TO-DATE↔executed、任务列举顺序、BUILD 20s↔17s）——无任何测试名、计数、增量、结果行差异 |
| 收尾 | 一次性克隆已删除；`~/fh-android-work` HEAD=0fa77df、status 0 行（未触碰）；无遗留 gradle 进程；磁盘回到 3.3G |

## ③ 逐项结论

### 1. IR5A-01 修复（run-device.mjs：`[device] 来源` 行纳入环境缺失处理）：正确，演练全通过

- **diff 逐行**：仅 228–234 行 7 行——注释 1 行说明口径与出处（IR5A-01），原两行 `describe().provenance` + log 纳入 `try`，`catch` 中 `EnvironmentError → fail(\`${e.message}（读取设备来源时失败）\`, 6)`、其余 `throw e`。`fail()` = 单行 `✗` + `process.exit`，天然无堆栈；`throw e` 直达 `main().catch` → `console.error` + exit 1 带堆栈。两分支与头注释/README 退出码口径（6=环境缺失无堆栈；1=运行器自身异常带堆栈）严格对齐。
- **P3′（第五轮正题复现：仅 `ro.build.fingerprint` 失败）**：退出 **6**（第五轮为 1 带堆栈）、单行 `✗ adb shell getprop ro.build.fingerprint 失败: …（设备是否中途离线…）（读取设备来源时失败）`、`at ` 堆栈帧 0 个、最后一笔 adb 调用即该 getprop——修复实证成立；新后缀「（读取设备来源时失败）」使失败点可辨。
- **P3″（非 EnvironmentError 注入：预加载补丁在 spawnSync 层对同一属性抛 TypeError）**：退出 **1**、8 个堆栈帧，帧序 `inject → adb :54 → describe :199 → main :231`——`throw e` 重抛路径保留，堆栈正指向新 try 块内调用点。
- **P4′（prepareDevice 内 `ro.product.model` 失败）**：退出 6、单行 ✗、无堆栈——准备阶段既有路径不受影响（回归通过）。
- **P5（`--rehearse --mode normal`）**：`if (!rehearse)` 守卫 + 实测——无 `[device]` 行（计数 0）、全程零 adb 调用（无 adb-calls.log）、标签「JVM 排练（Robolectric，不是设备证据）」、报告 kind=rehearsal、fake gradle 失败 → 退出 2。rehearse 分支不走这段，实证成立。
- **P1（成功路径回归：模拟器档全流程）**：`[device] 来源` 行照常打印（qemu=1 avd=fh-api35 宿主机KVM=no），流程继续到夹具/Gradle/结果段，报告 provenance 七字段齐、kind=device、git=0fa77df；多档命中（结果缺失 2 + 写入量不符 5）按 `EXIT_ORDER=[4,2,3,5]` 取 2 压 5，`RESULT FAIL (2)`——退出档位与优先序未动。
- **资源面**：新退出点位于 `startHarness()` 之前且 `prepareDevice` 只读设备信息、未改任何设置（`apply()` 未运行），`fail()` 退出无需恢复现场、无 PostgreSQL/端口遗留——与代码注释声明一致。
- **NOTICE 噪音行定性**：演练与真实证据日志中 `process.exit` 后出现的 `SYNCHRONOUS TERMINATION NOTICE`（来自 embedded-postgres 依赖链的 exit-hook 注册）只写 **stderr**、不影响退出码与 stdout 证据流，且被审绑定日志本就含 1 条（既有现象，非本轮 diff 引入）；不计为缺陷。

### 2. IR5A-04 修复（README 三处 CHG-006 前措辞）：全部改到位，无新误导

逐句与三方对照：

| 改写处 | 与运行器行为 | 与 AC-403/AC-401 原文 | 与 runbook |
| --- | --- | --- | --- |
| 表格行「设备测试包」「上设备前的排练」 | 与 `run-device.mjs` 设备分支（`:test-device:connectedDebugAndroidTest`）一致 | — | — |
| 运行块「设备（真机或 Android 模拟器，DEC-011）…模拟器三模式作为正式 device 证据（AC-403）的做法见 docs/device-emulator-runbook.md」 | 与标签「设备（真机或模拟器，来源见 [device] 行）」及 `[device] 来源` 行一致 | 与 AC-403 given/then（模拟器来源三要素、只支撑本条）一致 | 与 runbook 顶部 2026-12-03 更新段（「模拟器三模式**是** device 层证据，但只支撑 AC-403」）一致 |
| `--mode large-font # 字体 2.0`（删「（AC-401）」） | 用例复用 AC-401 场景但设备口径由 cases 声明——与末段新句一致 | AC-401 原文「真机」未动，large-font 模拟器运行不再冒称 AC-401 | 同上 |
| 「### 设备前置」+ 既有 provenance 条目 | provenance 打印/写入行为逐句相符（本轮 P1 实证） | 「AC-403 的模拟器证据必须附这一行，不得写成真机」与 AC-403 then 一致 | runbook environment 五要素 + `[device] 来源` 行要求一致 |
| 排练节「设备层结论以设备运行（真机或模拟器）为准：AC-403…是 device 证据口径，AC-401 只认真机（DEC-011）」 | — | 与 DEC-011 决策原文（adopted）逐点一致 | 一致 |
| 末段「AC-003/004/005，以及三模式下复用的 AC-401 凭证场景…`ac401_*` 是场景出处，设备口径声明只在证据的 `cases` 字段」 | 用例名即场景出处（重命名反而作废既有证据，第五轮已论证） | cases 字段与 TASK-002 cases=AC-003/004/005/403 机制一致 | 一致 |

结论：**IR5A-04 解决**。残留两处旧措辞（不构成冒充路径）记 IR6A-02（info）：「### 设备前置」下首条仍以「手机：…」开头（模拟器前置在 runbook，引用链已在运行块建立）；排练节「真机包中不存在」（指仪器测试包，现口径应作「设备测试包」）。

### 3. IR5A-03（changes/006「干净克隆」措辞）：已解决

工作区版 changes/006 执行记录现作「TASK-002 证据在**服务器工作克隆（`git status` 干净的检出）**重跑（36+14+4，RESULT PASS；审查员另在一次性克隆上独立复跑，结果逐字节一致）」，与绑定日志第 1 行 `repo: /home/fhdev/fh-android-work`、第 4 行 `git: 0fa77df…（工作区干净）` 不再矛盾；证据 JSON `environment` 字段同口径（「服务器工作克隆干净检出」）。本轮服务器复核确认 `~/fh-android-work` 确为 HEAD=0fa77df、status 0 行的工作克隆——描述与事实相符。

### 4. 假 PASS / 假证据（唯一阻断类）：未发现

绑定证据声称的运行在独立一次性克隆上完整复现：退出码 0、230 行、36+14+4 计数、无跳过、写入增量、`RESULT PASS`、PASSED 54 行、结构化过滤 diff 完全一致、全行差异皆为易变类。绑定链闭合：`spec_digest`/`code_digest` = 本机树与服务器干净克隆两棵独立树的复算值 = 任务书三值；JSON `timestamp` 与绑定日志第 3 行同毫秒；`git:` 行与 `environment` 字段描述相符（工作克隆干净检出，经实地核对）；cases 只声明 AC-003/004/005（AC-403 留给 device 层，未越权）。**证据真实、可复现。**

### 5. 既有 open 项状态核对

| 项 | 本轮状态 |
| --- | --- |
| IR2-02/05/07/11（非阻断） | 维持 open；相关面（apps/android、切片边界）零改动，无回归面 |
| IR2-06 | 维持已关闭：DEC-021 `adopted` 在位（本轮复核），切片/evidence/README 记录未回退 |
| IR2-18（亮屏/锁屏待设备层） | 维持 open；`evidence/task-002-device.json` 不存在（本轮确认），主体随 AC-403 模拟器三模式证据执行 |
| IR2-19/20（运行器日志精度 info） | 维持 open 无需改动：`pm path` 的 bare catch（run-device.mjs:144）与退出 6 不打 `RESULT FAIL` 行的路径本轮未触碰（diff 仅 228–234 行） |
| IR5-01/02/03 | CHG-006 已关闭（第五轮/就绪审查核实，本轮不重做） |
| IR5A-01 | **本轮确认解决**（0fa77df，见③.1） |
| IR5A-03 | **本轮确认解决**（见③.3） |
| IR5A-04 | **本轮确认解决**（残留 → IR6A-02，见③.2） |
| IR5A-02（过期 VM-0-3 提示词，未入库） | **维持 open**：`/workspace/t3dev/output/family-health-emulator-prompt.md` 实地确认仍为旧版（仍称模拟器「只是预演、不算 device 证据」、预检钉 `code_digest == 1d4d144c…`、称 main 顶端 `3da7518`）。按任务书约定本轮不重审、不进门禁；**向 VM-0-3 派工前必须按 AC-403/DEC-011 口径重新生成** |

## ④ 假 adb / 假 gradle 演练表（本机，脚本与状态在 /tmp/fhr6，仓库零写入）

假 adb 按 JSON 状态扮演设备（props 表、settings 落盘、按属性名注入 getprop 失败），每条调用原样记录；假 gradle 立即失败退出且不产结果文件，全程未启动真 Gradle。本机无 /dev/kvm → `kvmOnHost=no`。演练前 `git status --porcelain` 快照 17 行，演练后逐行一致。

| # | 场景 | 关键注入 | 退出码（期望） | 关键日志 |
| --- | --- | --- | --- | --- |
| P1 | 模拟器档全流程（normal，成功路径回归） | qemu=1、avd=fh-api35、characteristics=emulator、hardware=ranchu；无失败注入 | 2（2，fake gradle 无结果；EXIT_ORDER 取 2 压 5） | `[device] 来源: …characteristics=emulator qemu=1 avd=fh-api35 宿主机KVM=no`；报告 provenance 七字段齐（kind=device，git=0fa77df）；恢复序列末尾 `settings delete ×2 + reverse --remove` |
| P3′ | **[device] 行处离线**（IR5A-01 修复正题） | 仅 `ro.build.fingerprint` 失败 | **6（6）** | 单行 `✗ …（读取设备来源时失败）`，0 个堆栈帧；失败点即该 getprop；在 startHarness 之前退出，无 PG 遗留 |
| P3″ | describe 处非环境类异常 | 预加载补丁对同一属性抛 TypeError | 1（1，带堆栈） | `TypeError: 模拟非环境类运行器缺陷（注入）`，8 帧，帧序 `describe :199 → main :231`——重抛路径保留 |
| P4′ | prepareDevice 内离线（回归） | 仅 `ro.product.model` 失败 | 6（6） | 单行 `✗ adb shell getprop ro.product.model 失败…`，无堆栈 |
| P5 | `--rehearse --mode normal`（守卫验证） | 无（fake gradle 失败） | 2（2） | 标签「JVM 排练…」；`[device]` 行 0 条；adb 调用 0 次（无 adb-calls.log）；报告 kind=rehearsal |

共 5 次演练（另有 1 次 P1 因本审查员假 adb 不支持 `wm dismiss-keyguard` 而作废重跑——该次退出 6 恰好实证了 `apply()` 阶段 adb 失败按环境缺失处理的行为）。P1/P5 按预期在本机启动内嵌 PostgreSQL 夹具并走完恢复现场。

## ⑤ 发现清单（新发现自 IR6A-01 起）

| ID | severity | blocking | status | 位置/证据 | 一句话 |
| --- | --- | --- | --- | --- | --- |
| IR6A-01 | info | 否 | open | docs/device-emulator-runbook.md §5 示例日志（:304 附近）与 :310 | runbook 示例日志仍写 `[junit] 真机（normal）: 4 个用例…`，:310 解释「日志里的『真机』字样是运行器的既有标签，不代表这次是真机」——74fada0 已把运行器标签改为「设备（真机或模拟器，来源见 [device] 行）」（本轮 P1 实证），两处滞后；runbook 顶部更新段的「下文写于决策前」免责声明只覆盖路线甲/乙讨论，未覆盖此示例。纯文档、不进门禁、不构成冒充路径（新标签自释来源且证据以 `[device]` 行 + provenance 为准）；下次触碰 runbook 时同步两处 |
| IR6A-02 | info | 否 | open | tests/android/README.md:30、:42 | IR5A-04 三处已改到位后的残留：「### 设备前置」首条仍以「手机：…」开头（模拟器前置在 runbook，引用链已在运行块建立，不误导但可更准确）；排练节「真机包中不存在」（指仪器测试包，按新口径宜作「设备测试包」，与 :9 表格「设备测试包」统一）。攒到下次触碰 README 时统一 |
| IR5A-02（沿用） | medium | 否 | open | /workspace/t3dev/output/family-health-emulator-prompt.md（未入库） | 过期 VM-0-3 提示词未重新生成（本轮实地确认仍为旧版，与 DEC-011/AC-403/现 code_digest 三重冲突）；不属仓库内容、不进门禁；**派工前必须重新生成** |

无新增 low 及以上发现；本轮 diff 未引入任何代码缺陷。

## ⑥ 收口须同步的句子（主代理在收口提交处理；本审查员不改）

1. **evidence/README.md 第 9 行（TASK-002 段）**：「…task-002-review.json/.log 与 reviews/002-implementation{,-2,-3,-4}.md 是**四轮**独立审查（…第 2/3/4 轮 ready；当前有效、被 TASK-002 引用的是 task-002-review）。两者均绑定当前 spec_digest 与 TASK-002 范围的 code_digest **1d4d144c…**（实现提交 0de702c 加收尾提交至 **0156d87**）。」→ 需改为**六轮**（第 5/6 轮 ready）、列表补 `-5,-6`、当前有效改 **task-002-review-6**、code_digest 改 **2cab66ef…**、提交至 **0fa77df**，并补记 IR5A-01/03/04 已处理与 IR6A-01/02、IR5A-02 open。（任务书已声明此句故意未改待本 verdict；TASK-001 段主代理已同步至第七轮，无需再动。）
2. **changes/006（工作区）快照段**：「TASK-002 范围代码摘要=`4bad894f…`（`1d4d144c…` → 本值，仅因 tests/android/run-device.mjs 来源记录与 README），全量代码摘要=`827ee690…`（提交 74fada0）。」→ 0fa77df 已使 CODE 变为 **2cab66ef…**，收口提交时按该段自述（「以收口提交的值为准并在此更新」）更新两个值；同文件证据链条目（CODE `1d4d144c… → 4bad894f…`）可续写 `→ 2cab66ef…（0fa77df，IR5A-01/04 修复）`。
3. **changes/006 独立审查结论段**：「**TASK-001 第七轮 / TASK-002 第五轮**：REVIEW_PENDING」→ 补第六轮 verdict=ready、0 阻断、findings IR6A-01/02（info，open）与 IR5A-02（open，未入库）；「收口提交另触及」文件清单补 `reviews/002-implementation-6.md`、`evidence/task-002-review-6.log`（连同 `evidence/task-002-review.json` 重绑本轮记录）。
4. **specs/tasks.json TASK-002 note**：现止于 CHG-006 重绑段，未记录 74fada0/0fa77df 与第 5/6 轮审查结论（note 不在摘要内）；随收口提交补写，并保持「TASK-002 保持 in_progress 直至 AC-403 device 层证据补齐并复审」口径。

## ⑦ Limitations（本轮没做的事）

1. **无真机、无模拟器**：全部设备侧行为经假 adb（属性表 + 注入失败）与静态读码得出；getprop 属性名可用性与取值语义依据 AOSP 属性语义与合成属性档，未在任何真实 Android 系统上验证（沿第五轮）。
2. **0fa77df 的修复代码未经真实设备/真实 Gradle 执行**：新 try/catch 块在假 adb + 假 gradle 上验证五类路径（成功/环境缺失/非环境异常/准备阶段/rehearse 守卫）；connectedDebugAndroidTest 的真实链路未跑。
3. **本轮未跑 Robolectric 排练**：rehearse 分支除守卫路径外零改动（P5 验证其不进新块），第四/五轮排练结论沿用。
4. **TASK-002 仍缺 device 层**：AC-403 三模式证据不存在，`evidence/task-002-device.json` 未写（本轮确认）；TASK-002 必须 in_progress；AC-003/004/005/401/403 状态保持 `specified`、AC evidence 保持空，不得改动。
5. **IR5A-02 未重审**（按任务书约定）：过期提示词只做现状确认；重新生成后的提示词不在本轮审查范围。
6. **NOTICE 噪音行**定性到依赖链（exit-hook 经 embedded-postgres 导入注册）与流 向（stderr、不影响退出码/stdout 证据），未深究至该包源码级。
7. 服务器上 `/opt/family-health`、`~/fh-android-work`、`~/.gradle`、`/opt` 全程未触碰；一次性克隆已删除，仅保留一份日志 `fhdev@1.15.62.20:~/fh-rev6-integration.log`（230 行）。

## ⑧ verdict

**ready**（本轮增量全部核实：74fada0..0fa77df 仅两文件七行级改动——IR5A-01 修复经五类假 adb 演练实证（环境缺失退出 6 无堆栈、非环境异常退出 1 带堆栈、准备阶段与 rehearse 路径不变、成功路径与 EXIT_ORDER 不变）；IR5A-04 三处措辞与运行器/AC-403/AC-401/DEC-011/runbook 逐点一致、无冒充路径；IR5A-03 措辞与日志互证；integration 证据在干净一次性克隆独立复跑逐字节级复现（230 行、36+14+4、增量、RESULT PASS、PASSED 54/54、结构化 diff 一致），三值绑定在两棵独立树闭合；既有 open 项状态不变、IR2-06 关闭复核在位；新发现仅两条 info 文档漂移，0 阻断。前置条件不变：AC-403 device 层证据补齐并复审前 TASK-002 保持 in_progress；IR5A-02 提示词须在向 VM-0-3 派工前重新生成。）

同时明确声明：

1. 本轮只写了 `reviews/002-implementation-6.md` 与 `evidence/task-002-review-6.log` 两个文件，未改动任何代码/测试/规约/证据，未执行 git commit/push。
2. 本机仓库除上述两个文件外无任何新文件或改动（演练产物全在 gitignore 的 build 目录与 /tmp/fhr6；`git status --porcelain` 的其余条目与审查开始时逐行相同，均为主代理的重绑文件）。审查员证据日志经凭证模式扫描：10 处命中全部为良性（6 处为 `runbook.md` 文件名子串、4 处为 README 明示的测试夹具身份 `ok.and-member`），零真实凭证。
3. 对下一步工作最要紧的两条：收口提交按 ⑥ 清单同步四处句子并重绑 `evidence/task-002-review.json` 为本轮记录；向 VM-0-3 派工前重新生成模拟器提示词（IR5A-02）。

**VERDICT: TASK-002=ready CODE=2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c**
