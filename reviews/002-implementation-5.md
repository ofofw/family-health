# TASK-002 实现独立审查（第五轮增量复核，reviews/002-implementation-5.md）

## ① 头部

- 审查员：claude-sonnet-5-5（独立审查代理，独立于实现代理与就绪审查员；上一位第五轮审查员因 API 限流未留下任何文件，本轮从头做）。
- 日期：2026-12-03。
- 被审提交：`74fada0dec823ddbe45ab35f3c02b2d237b0e55e`（本机 HEAD；第四轮所审 `0156d87` 之后共 7 笔提交，其中触及 TASK-002 allowed_paths 的只有 74fada0）。工作区含主代理已重绑、尚未提交的 `changes/006`、`evidence/`、`reviews/001-slice-readiness.json` 与新立 `reviews/002-slice-readiness.{json,md}`——均属审查对象。
- 三项摘要（本机 `tools/check_specs.py` 复算，与任务书及工作区重绑证据一致）：
  - SPEC_SHA256 = `f0a03e04a2a8076d9c808a7d0cb9baaa0355f3abd4ba1a351c31f0f5cdb9bc15`
  - TASK_DEFINITIONS_SHA256 = `762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd`
  - TASK-002 范围 CODE = `4bad894f98d31e350c3d09b8f99986215c8058a87549efa58694463908b8f62a`（较第四轮 `1d4d144c…` 变化仅因 `tests/android/run-device.mjs` 来源记录与 `tests/android/README.md` 一行；`apps/android` 与 `run-integration.mjs` 在 0156d87..74fada0 零改动，diff 为空）
- 审查范围：(1) 74fada0 的 `run-device.mjs` provenance 新代码静态审查 + 假 adb 演练（本机无 adb，无真机/模拟器）；(2) CHG-006 规约批次的 DEC-011 口径一致性（运行器 / tests README / runbook / AC-403 原文 / VM-0-3 提示词五处）与 `specs/snapshot-inputs.json` 排除项；(3) 工作区重绑的 `evidence/task-002-integration.{json,log}` 假 PASS 检查（服务器一次性克隆独立复跑）；(4) 既有 open 项状态核对；(5) 退出码契约与 `--continue` 回归。
- 服务器路径：一次性克隆 `/home/fhdev/fh-review-task002-5`（自 `/opt/family-health` 裸库克隆，顶端即 74fada0，工作区 0 行改动；审查结束已删除，仅保留日志 `fhdev@1.15.62.20:~/fh-review-task002-5-integration.log`，230 行 / 11780 字节）。

## ② 实际执行的命令与关键输出

### 本机（1 CPU，无 Java/Android SDK/adb，未跑真 Gradle）

| 命令 | 结果 |
| --- | --- |
| `python3 tools/check_specs.py --digest` / `--task-digest` / `--code-digest TASK-002` | 三个值与头部一致；CODE 与工作区 `evidence/task-002-integration.json` 的 `code_digest` 逐字一致 |
| `python3 tools/check_specs.py` | 6 行 FAIL：TASK-001 ×2 对 + TASK-002 ×1 对。归因核实：TASK-001 对来自 `task-001-review-6.json`（绑旧 SPEC 65e2ef64，done 任务 `evidence()` 被调用两次故成对出现两次）；TASK-002 对来自 `task-002-review.json`（第四轮记录，待本轮替换）——即 changes/006 宣告的「只剩两项审查记录待新轮次替换」。TASK-001 contract/integration 与 TASK-002 integration（重绑版，绑 f0a03e04/4bad894f·8f7c3ca3）**全部通过** in_progress/done 新鲜度校验；SLC-001/SLC-002 就绪记录均无 FAIL |
| 证据 JSON 逐字段核对 | 11 项必填字段齐全；`cases=["AC-003","AC-004","AC-005"]`（AC-403 留给 device 层，未越权声称）；`timestamp 2026-12-03T06:54:02.957Z` 与日志第 3 行同毫秒；`exit_code=0`；`output_path` 实文件 230 行、含 `RESULT PASS` |
| `git diff 0156d87..74fada0 -- apps/android tests/android/run-integration.mjs` | **空**（生产代码与集成运行器零改动） |
| `git log -1 c41b393` + `git diff --stat c41b393 74fada0` | c41b393 为 74fada0 的 amend 前身（同题提交，diff 仅 run-device.mjs 5 行 + README 1 行）；证据 note 如实记录 c41b393 与 74fada0 各跑过一次，最终绑定 74fada0 的复跑——历史链完整 |
| `find apps/android tests/android -type l` | 0（符号链接门禁通过） |
| 凭证扫描 `evidence/task-002-integration.log` | `ok.<name>`/`revoked.<name>`/`eyJ`/`Authorization`/`Bearer` 零命中 |
| 假 adb / 假 gradle 演练 ×4 | 见④；脚本与状态全在 /tmp/fhr5，仓库零写入（`git status --porcelain` 演练前后逐行相同） |

### 服务器（root 登录、以 fhdev 运行；一次只跑一个 Gradle，全程共 1 次）

| 命令 | 结果 |
| --- | --- |
| 勘察 | 磁盘 3.3G 可用；`/opt/family-health` 顶端 74fada0；`~/fh-android-work`（分支 wip）HEAD=74fada0、`status --porcelain` 0 行；python3 3.11.6；无 gradle 进程 |
| `git clone /opt/family-health → ~/fh-review-task002-5` | HEAD=74fada0，克隆后 0 行改动 |
| `npm ci`（services/api、tests/integration）+ `npm run build` | 构建通过；`contract.generated.json: 21 operations` |
| `--code-digest TASK-002`（干净克隆 / **编译过的** `~/fh-android-work`，后者实存 `.kotlin/` 与 `app/build/`） | 两树同为 `4bad894f…`——CHG-006 的 `.kotlin`/`local.properties` 排除项实证有效（第四轮记录的「编译树 e7fab4f2 ≠ 干净树 1d4d144c」漂移已消除）；`--digest`/`--task-digest` 在克隆上亦与头部一致 |
| `node tests/android/run-integration.mjs`（`JAVA_HOME=/opt/jdk-17 ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk`） | **EXIT=0**；`git: 74fada0…（工作区干净）`；BUILD SUCCESSFUL in 20s；单元 36 + 集成 14 + 应用单元 4，失败 0 跳过 0；`[db] 写入增量 {"patients":7,"families":1,"memberships":1}` 与期望一致；`RESULT PASS`；跑后克隆 `status --porcelain` 0 行 |
| 与被审证据 log 结构化比对 | 两侧 230/230 行；`grep -E 'PASSED$|FAILED$|SKIPPED$|^\[junit\]|^\[db\]|^RESULT'` 过滤后 diff **完全一致**，PASSED 行 54/54；其余差异全部为易变类（pg 随机目录名与日志时间、Gradle UP-TO-DATE↔FROM-CACHE↔executed、任务列举顺序、时间戳/端口/PID）——无任何测试名、计数、增量、结果行差异 |
| 收尾 | 一次性克隆已删除（磁盘回到 3.3G）；`~/fh-android-work` 全程未被触碰（0 行改动）；无遗留 gradle 进程 |

## ③ 逐项结论

### 1. 假 PASS / 假证据（唯一阻断类）：未发现

工作区重绑的 `evidence/task-002-integration.{json,log}` 在干净克隆上完整复现：退出码、36+14+4 计数、无跳过、写入增量、`RESULT PASS`、230 行、测试名集合逐字节一致；`spec_digest`/`code_digest` 与两棵独立树的复算值一致；日志 `git:` 行与 `environment` 字段描述相符；cases 未越权（只声明 AC-003/004/005，AC-403 留给 device 层）。证据真实、可复现。

**一处如实指出**：changes/006 执行记录称 TASK-002 证据「在服务器干净克隆重跑」，而绑定日志第 1 行是 `repo: /home/fhdev/fh-android-work`——实际是**既有工作克隆**（wip=74fada0、git 工作区干净，非一次性克隆）。这不影响绑定有效性（见 IR5A-03）：证据 JSON 的 `environment` 字段本身写的是「服务器工作克隆干净检出」，如实；且我在两棵树上复算摘要相同（排除项修复后编译树漂移已消除），加上我在真正的一次性克隆重跑通过，双重复证。

### 2. DEC-011 口径一致性：四处一致，一处过期（IR5A-02）

| 材料 | 结论 |
| --- | --- |
| `tests/android/run-device.mjs` | `prepareDevice().describe()` 新增 `provenance`（fingerprint/sdk/hardware/characteristics/qemu/avd/kvmOnHost）并在 `main()` 打印 `[device] 来源:` 一行；标签改「设备（真机或模拟器，来源见 [device] 行）」。覆盖 AC-403 要求的「系统指纹、有无 KVM、AVD 名」（AVD 配置与启动命令属环境字段，由证据 JSON 的 environment 承载，与 evidence/README 的要求一致） |
| `tests/android/README.md` | 新增条目与运行器行为逐句相符（打印内容、写入 provenance、模拟器可辨、AC-403 证据必须附该行、不得写成真机）。但其余段落残留三处 CHG-006 前措辞（见 IR5A-04） |
| `docs/device-emulator-runbook.md` | 顶部 2026-12-03 更新段明确「模拟器三模式**是** device 证据但只支撑 AC-403、cases 必须 ["AC-403"]、environment 五要素」，并声明下文「路线甲/乙」「不作 device 证据」为决策前背景；§5「跑三模式」与「带回后的处理（CHG-006 后）」段已按新口径改写（`evidence/task-002-device.json`，AC-401 保持 specified）。内部一致 |
| `specs/acceptance.json` AC-403 | given 写明模拟器版本/镜像/AVD，then 要求三模式全过无跳过、证据标明来源、**模拟器证据只支撑本条不冒充 AC-401**；AC-401 原文未动（逐字核对为第四轮已核文本）；TASK-002.cases=["AC-003","AC-004","AC-005","AC-403"] |
| `/workspace/t3dev/output/family-health-emulator-prompt.md`（未入库） | **过期，与上述四处冲突**（IR5A-02）：仍称模拟器运行「只是预演、不算 device 证据」；预检钉死 `--code-digest == 1d4d144c…`（现值 4bad894f…，照此执行会在起跑前停下）；称 main 顶端 `3da7518`（现 74fada0）；未提 AC-403 与 cases/environment 要求。须重新生成后再交 VM-0-3 |

**「模拟器证据被误记为真机」的漏洞排查**：未发现构成假证据的路径。模拟器档（qemu=1、avd 非空、characteristics=emulator、hardware=ranchu）与真机档（属性缺失 → 行打印 `qemu=0 avd=-`，报告原样存空串）演练可辨；报告 `kind` 恒为 `'device'`（运行器固定字段，真机/模拟器共用），但 provenance + `[device] 来源` 行 + evidence/README 对 environment 的强制五要素使来源必然留痕；`ac401_invalid_credential_is_explained_and_can_be_corrected` 等用例名编码的是**场景出处**（AC-401 的可读性场景被 AC-403 三模式复用），不是设备口径声明，设备口径声明只存在于 device 证据的 `cases` 字段——重命名用例反而会作废既有证据，不建议改。结论：运行器无需为本轮改动（IR5A-01 除外，非阻断）。

### 3. 新代码静态审查 + 假 adb 演练

- **getprop 可用性与空值**：六个属性在 AOSP 真机/模拟器上均系标准属性；属性未设时 `adb shell getprop` 以退出码 0 返回空串，`adb()` 的 `r.stdout.trim()` 照常返回，不抛错。演练 P2（真机档，无 `ro.kernel.qemu`/`ro.boot.qemu.avd_name`）实证：行打印 `qemu=0 avd=-`、流程继续、报告 `provenance` 存空串——「`ro.boot.qemu.avd_name` 真机为空会抛」**不会发生**。
- **`deviceOnline=false` 抛错路径**：`deviceOnline` 置位前的唯一 adb 调用（`devices`）与 prepareDevice 内失败仍走 `fail(...,6)` 无堆栈（演练 P4 实证，第四轮结论不受影响）。**但**新 `[device] 来源` 行的 `device.describe()` 位于该 try/catch **之外**（run-device.mjs:228-231）：此刻 `deviceOnline` 已为 true，adb 失败抛 `EnvironmentError` 后无处可捕，直达 `main().catch` → 退出 1 带堆栈（演练 P3 实证，堆栈帧 `describe :199 → main :229`）。这与头注释/README「6 环境缺失（…设备中途离线、adb 失败）」的枚举冲突——同一操作在 summary 处（主 try 内）却是退出 6。窗口极窄（设备确认在线后毫秒级）、失败响亮、无假证据风险 → IR5A-01（low，非阻断）。
- **kvmOnHost**：`process.platform === 'linux' && existsSync('/dev/kvm')`，字段名如实（macOS 无 /dev/kvm 报 no，不冒充有硬件加速）；本机无 /dev/kvm，演练恒 `no`。
- **其余回归**：rehearse 分支不受影响（describe 返回无 provenance 的对象，`if (!rehearse)` 守卫住）；恢复现场序列照常执行（P1/P2 调用日志末尾 `settings delete ×2 + reverse --remove`）；`existsSync` 导入即用即走，无残留。

### 4. 既有 open 项状态核对

| 项 | 本轮状态 |
| --- | --- |
| IR2-02（缓存键无回归断言） | 维持 open（非阻断）；`apps/android` 零改动，无回归面 |
| IR2-05/07/11（接受为边界） | 维持 open（非阻断）；相关面零改动 |
| IR2-06（幂等键不跨进程存活） | **确认已由 DEC-021 关闭**：decisions.json 中 DEC-021 `adopted`；`specs/slices/001-family-access.md` 边界备注在位；evidence/README、TASK-002 note 同步。第四轮的「待规约侧备注」已落地 |
| IR2-18（亮屏/锁屏行为待设备层验证） | 维持 open；确认主体随 AC-403 模拟器三模式证据执行，本轮仍 open（符合预期） |
| IR2-19/20（运行器日志精度 info 项） | 维持 open 无需改动：`pm path` 的 bare catch（:144）与退出 6 不打 `RESULT FAIL` 行的路径本轮未触碰 |
| IR5-01/02/03 | CHG-006 已关闭（就绪审查核实，本轮不重做；检查器 `tasks_shape_errors` 等加固在位） |

### 5. 退出码契约与 `--continue`

`run-integration.mjs` 零改动：退出码 0/1/2/3/4/5、`EXIT_ORDER=[4,2,3,5]`、`--continue`（:121）原样，本次复跑实证通过。`run-device.mjs` 的退出档位与优先序未动；唯一新退出路径即 IR5A-01（仍响亮失败，不产生 PASS 误判）。

## ④ 假 adb / 假 gradle 演练表（本机，脚本与状态在 /tmp/fhr5，仓库零写入）

假 adb 按 JSON 状态扮演设备（props 表、settings 落盘、按属性名注入 getprop 失败），每条调用原样记录；假 gradle 立即失败退出且不产结果文件，全程未启动真 Gradle。本机无 /dev/kvm → `kvmOnHost=no`。

| # | 场景 | 关键注入 | 退出码（期望） | 关键日志 |
| --- | --- | --- | --- | --- |
| P1 | 模拟器档全流程（normal） | qemu=1、avd=fh-api35、characteristics=emulator、hardware=ranchu | 2（2，fake gradle 无结果；2 压 5） | `[device] 来源: fingerprint=google/sdk_gphone64_x86_64/… sdk=35 hardware=ranchu characteristics=emulator qemu=1 avd=fh-api35 宿主机KVM=no`；报告 provenance 七字段齐；恢复序列末尾 `settings delete ×2 + reverse --remove` |
| P2 | 真机档全流程（qemu/avd 属性缺失） | characteristics=default、hardware=gs101 | 2（2） | `… characteristics=default qemu=0 avd=- 宿主机KVM=no`，不抛错；报告存空串 `{"qemu":"","avd":""}` |
| P3 | **[device] 行处离线**（IR5A-01 正题） | 仅 `ro.build.fingerprint` 失败 | **1（1，实为契约应为 6）** | `EnvironmentError: adb shell getprop ro.build.fingerprint 失败…`，堆栈帧 `describe :199 → main :229 → :320` |
| P4 | prepareDevice 内离线（回归） | 仅 `ro.product.model` 失败 | 6（6） | 单行 `✗ adb shell getprop … 失败…`，无堆栈 |

共 4 次运行；P1/P2 按预期在本机启动内嵌 PostgreSQL 夹具并走完恢复现场。

## ⑤ 发现清单（新发现自 IR5A-01 起）

| ID | severity | blocking | status | 位置/证据 | 一句话 |
| --- | --- | --- | --- | --- | --- |
| IR5A-01 | low | 否 | open | tests/android/run-device.mjs:228-231；演练 P3 | 新增 `[device] 来源` 行的 `describe()` 在准备阶段 try/catch 之外：设备在此毫秒级窗口离线时以退出码 1 带堆栈退出，而头注释/README 将「设备中途离线、adb 失败」归 6（同一 describe 在 summary 路径即退出 6）。失败响亮、无假证据风险；攒到下次触碰 run-device.mjs 时把该调用挪进 try（或就地捕获 EnvironmentError → fail(msg,6)）即可 |
| IR5A-02 | medium | 否 | open | /workspace/t3dev/output/family-health-emulator-prompt.md（未入库） | VM-0-3 提示词整体停留在 CHG-006 前：①称模拟器运行「只是预演、不算 device 证据」（与 DEC-011/AC-403「是 device 证据、只支撑 AC-403」相反）；②预检钉死 code_digest `1d4d144c…`（现值 `4bad894f…`，照跑会在起跑前停下）；③称 main 顶端 `3da7518`（现 74fada0）；④无 AC-403、cases=["AC-403"]、environment 五要素（AVD 配置/fingerprint/KVM/启动命令/TalkBack 来源与 sha256）与 `[device] 来源` 行随附的要求。**重新生成后方可交 VM-0-3**；不属仓库内容、不进门禁，故非阻断 |
| IR5A-03 | info | 否 | open（措辞） | changes/006（工作区）执行记录 vs evidence/task-002-integration.log 第 1 行 | changes/006 称「在服务器干净克隆重跑」，日志 `repo: /home/fhdev/fh-android-work` 实为既有工作克隆（git 工作区干净）。证据 JSON `environment` 字段如实写「工作克隆干净检出」，且两树摘要复算相同 + 本轮一次性克隆独立复跑通过，绑定完整性不受影响。仅建议下次触碰 changes/006 时改一个词 |
| IR5A-04 | info | 否 | open（文档漂移） | tests/android/README.md（运行代码块注释、JVM 排练节、末段） | 三处 CHG-006 前措辞未同步 DEC-011：`--mode large-font # 字体 2.0（AC-401）`、「AC-401 及任何设备层结论仍以真机运行为准」（AC-403 已是模拟器口径的 device 证据）、「设备用例覆盖的每个验收条目（AC-003/004/005/401）」。新增条目本身口径正确，不构成冒充路径；攒到下次触碰 README 时统一改为 AC-403 表述 |

## ⑥ Limitations（本轮没做的事）

1. **无真机、无模拟器**：全部设备侧行为经假 adb（属性表 + 注入失败）与静态读码得出；getprop 属性名可用性依据 AOSP 属性语义与两个合成属性档，未在任何真实 Android 系统上验证；`ro.kernel.qemu` 在个别厂商 ROM 上的取值差异未实测。
2. **74fada0 的新代码未经任何真实设备执行**：provenance 读取与 `[device] 来源` 行只在假 adb 上跑通；IR2-18（亮屏/锁屏）继续悬置，随 AC-403 模拟器证据确认。
3. **本轮未跑 Robolectric 排练**：排练分支代码除标签字符串外零改动，第四轮排练结论沿用；device 运行器的 Gradle 路径（connectedDebugAndroidTest）完全未执行。
4. **TASK-002 仍缺 device 层**：AC-403 三模式证据不存在，`evidence/task-002-device.json` 未写；TASK-002 必须 in_progress。
5. AC 状态不得改动：AC-003/004/005/403 保持 `specified`、evidence 保持空；AC-401 同（留给 SLC-005 真机）。
6. 服务器上 `/opt/family-health`、`~/fh-android-work`、`~/.gradle/init.d/`、`/opt` 安装全程未触碰；一次性克隆已删除，仅保留一份日志。

## ⑦ verdict

**ready**（integration 证据经本机复算与服务器一次性克隆独立复跑双重确认真实可复现——计数/增量/退出码/230 行/测试名集合逐项一致；TASK-002 范围 CODE 与规约摘要三值绑定有效且编译树漂移已被 CHG-006 排除项实证消除；DEC-011 口径在仓库内四处一致、无「模拟器冒充真机」的可利用路径；新代码两处空值/契约疑虑一实证无碍、一列为 low 非阻断；IR2-06 确认关闭、其余 open 项维持。0 阻断。前置条件不变：device 层证据补齐并复审前 TASK-002 保持 in_progress。）

同时明确声明：

1. 本轮只写了 `reviews/002-implementation-5.md` 与 `evidence/task-002-review-5.log` 两个文件，未改动任何代码/测试/规约/证据，未执行 git commit/push。
2. 本机仓库除上述两个文件外无任何新文件或改动（演练产物全在 gitignore 的 build 目录与 /tmp/fhr5；`git status --porcelain` 的其余条目与审查开始时逐行相同，均为主代理的重绑文件）。
3. IR5A-02 须在向 VM-0-3 派工前处理（重新生成提示词），否则执行器会按旧口径或卡在 code_digest 预检——这是本轮对下一步工作最要紧的一条。

**VERDICT: TASK-002=ready CODE=4bad894f98d31e350c3d09b8f99986215c8058a87549efa58694463908b8f62a**
