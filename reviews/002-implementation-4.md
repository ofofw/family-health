# TASK-002 实现独立审查（第四轮增量复审，reviews/002-implementation-4.md）

## ① 审查范围与方法

- 被审提交：实现收尾 `0156d87bc0f9d855bf5d353b7df8ff472b8b91a4`（作者 pi，2026-12-02 13:27 +0800）与证据提交 `6417645bedef836b40687cbd9a27e935d9a2e059`（本机仓库 HEAD，`git status` 干净）。第 3 轮（verdict=ready，绑定 `098afdc`/CODE `74a0f671…`）之后仅此两笔提交。
- 增量面 = `git diff 098afdc..0156d87`（2 个文件，25 增/14 删）：`tests/android/run-device.mjs`（`deviceOnline` 标志、`prepareDevice` 收进 try/catch、`restore()` 逐项尽力、头注释退出码行）与 `tests/android/README.md`（退出码 6 列表补「设备中途离线」）。证据提交 6417645 只改 `evidence/task-002-integration.{json,log}`、`reviews/002-implementation-3.md`、`specs/tasks.json` 的 TASK-002 note（均不在 TASK-002 allowed_paths 内）。
- 逐行审读 diff 与现源码；实现者声称只作线索，以下每个结论都以本机复算、自写假 adb/假 gradle 的无真机演练（13 个场景）或服务器独立复跑为准。
- 本机（1 CPU，无 Java/Android SDK，无真 adb）：假 adb 按环境变量扮演设备现场，假 gradle 立即失败退出，确保绝不启动真 Gradle；进入 `apply()` 的场景按预期在本机启动内嵌 PostgreSQL 夹具（`tests/integration/node_modules` 与 `services/api/dist` 已就位）。构建/测试全部在服务器以 fhdev 身份执行（共 2 次 Gradle 调用）。

### 实际执行的命令与结果（本机）

| 命令 | 结果 |
| --- | --- |
| `python3 tools/check_specs.py` | PASS，退出码 0；`SPEC_SHA256=65e2ef64…06f5`、`TASK_DEFINITIONS_SHA256=1f825e0a…b21d`（均与前两轮一致，未变） |
| `python3 tools/check_specs.py --code-digest TASK-002` | `1d4d144c5793dc9b4fde297a611604d098b2f96589918ee5d6b84bcf74efe42a`（与证据 JSON `code_digest` 及 6417645 提交信息声称值逐字一致） |
| `python3 tools/check_specs.py --code-digest TASK-001` | `268fc33a…`（交叉验证检查器取范围摘要的行为，未变） |
| `python3 -m unittest tools/tests/test_check_specs.py` | 32 项，**1 failure + 2 error**，与前两轮逐字同归因（`apps/android` 夹具 `FileExistsError` ×2 + TASK-002 前置依赖断言）——夹具过期、检查器行为正确，非阻断不重查 |
| `git diff c59ff24..0156d87 --stat` | 仅 `run-device.mjs`、`README.md` + 证据/第 2 轮报告/tasks.json（c59ff24 之后入库的第 2 轮报告） |
| `git diff 0de702c..0156d87 -- apps/android/app apps/android/core-api` | **空**（生产代码自被审实现提交起零改动） |
| `git diff 098afdc..0156d87 -- tests/android/run-integration.mjs` | **空**（集成运行器未动，其退出码路径不受本轮影响） |
| `find apps/android tests/android -type l` | 无符号链接（代码清单摘要可信门禁） |
| 凭证扫描（新证据 log；grep `ok\.[a-z]`/`revoked\.[a-z]`/eyJ/Authorization/Bearer） | 仅命中两条**测试用例名**，无夹具令牌字面量；`evidence/` 无排练产物 |
| 逐项绑定比对 | 证据 JSON `spec_digest`/`code_digest` 与本机复算一致；`cases` 只含 AC-003/004/005；11 项必填字段齐全；`timestamp 2026-12-02T05:28:23Z` 与日志第 3 行 `时间: 2026-12-02T05:28:23.831Z` 同秒；日志 `git: 0156d87…（工作区干净）`、230 行（与 note「日志 230 行」一致）、`[junit]` 三行 36/14/4 失败 0 跳过 0、`[db]` 写入增量一致、`RESULT PASS`、`exit_code=0` |
| 无真机演练 | 13 个场景（见③），自写假 adb + 假 gradle，退出码全部符合期望 |

### 实际执行的命令与结果（服务器，root 登录、以 fhdev 运行；一次只跑一个 Gradle；共 2 次 Gradle 调用）

从 `/opt/family-health` 裸库（顶端即 6417645）克隆一次性目录 `~/fh-review-task002-4`，检出 6417645（HEAD=`6417645b…`，工作区干净，0 行改动）；从 `~/fh-android-work` 只读复制 `services/api/node_modules` 与 `tests/integration/node_modules`；`npm run build` 退出 0。全程未触碰 `/opt/family-health`、`~/fh-android-work`（只读复制）、`~/.gradle/init.d/mirrors.init.gradle`、`/opt` 安装，未跑模拟器。环境：`JAVA_HOME=/opt/jdk-17`、`ANDROID_HOME=/opt/android-sdk`、`ANDROID_SDK_ROOT=/opt/android-sdk`、`PATH=/opt/node-v24.22.3-linux-x64/bin:/opt/jdk-17/bin:$PATH`；排练另设 `FH_ROBOLECTRIC_REPO=https://mirrors.cloud.tencent.com/nexus/repository/maven-public/`。

| 命令 | 退出码 | 关键结果行 |
| --- | --- | --- |
| `node tests/android/run-integration.mjs` | 0 | `git: 6417645…（工作区干净）`；单元 36 / 集成 14 / 应用单元 4，失败 0 跳过 0；`[db] 写入增量 {"patients":7,"families":1,"memberships":1}` 与期望一致；`RESULT PASS` |
| `node tests/android/run-device.mjs --rehearse --mode normal` | 0 | `git: 6417645…（工作区干净）`；排练 4 用例，失败 0 跳过 0；写入增量 `{"patients":1,"families":0,"memberships":0}` 一致；`RESULT PASS`（排练不是证据） |

每次运行后 `git status --porcelain` 均为 0 行；克隆已删除，日志保留 2 份：`fhdev@1.15.62.20:~/fh-review-task002-4-{integration,rehearse-normal}.log`（230 / 122 行）。

## ② 逐项核验结果

### 1. IR2-16 关闭（头注释退出码口径）

`run-device.mjs:12-13` 现为：`1 用法错误（或运行器自身异常，带堆栈）… 6 环境缺失（无设备、设备中途离线、无 TalkBack、无障碍设置未生效、adb 失败）。口径与 tests/android/README.md 一致`，并注明多档取 `EXIT_ORDER` 靠前一档、Gradle 原始码不外传。README 本提交同步给 6 的列表补上「设备中途离线」（`tests/android/README.md:48`）。两处逐条相符：1 的双语义、6 的枚举、4>2>3>5、「`[gradle] exit N` 只留日志」「结果齐全而 Gradle 非零按 4」均与源码一致（源码 `:44` EXIT_ORDER 未动，`:279` 兜底未动）。**IR2-16 关闭**。

### 2. IR2-17 关闭（确认在线后 adb 裸调用失败 → 6，无堆栈）

改动语义逐路径核验（行号按现源码）：

- `adb()`（:52-62）：`deviceOnline` 在 `adb devices` 检查通过后置 true（:140）；此后**任何** adb 非零退出（含 spawnSync 启动失败，`r.error?.message` 已并入 detail）抛 `EnvironmentError`；否则抛普通 `Error`。后者实际不可达——`deviceOnline=false` 期间唯一 adb 调用是 `prepareDevice` 里的 `devices`（:137），且它已被自己的 try 拦为 `fail(...,6)`；保留该分支属防御性代码，无害。
- `main()`（:214-217）：`prepareDevice()` 收进 try，`EnvironmentError` → `fail(e.message, 6)`（无堆栈）；非 EnvironmentError（运行器自身缺陷）→ rethrow → `main().catch` → 退出 1 带堆栈，与 README「1 用法错误（或运行器自身异常，带堆栈）」口径一致。
- **准备阶段确实只读不写**：`prepareDevice` 全部调用为 `devices`/`getprop`/`wm size|density`/`pm path`/`settings get`，第一个写操作在 `apply()`（`reverse`，:174）；`startHarness`（:219）在 prepare 之后、apply 之前——harness 失败时设备同样未被改。「准备失败无需恢复现场」成立。
- **实证（无堆栈）**：S7（`getprop` 失败模拟准备阶段离线）退出 6，日志仅一行 `✗ adb shell getprop … 失败: error: device offline（设备是否中途离线或拒绝了该命令？…）`，无 `Trace`/`at `（grep 计数 0）；S8/S8b（进入 `apply()` 后 `settings put` 失败）退出 6，恢复尝试照跑（见②-3），同样无堆栈。**IR2-17 关闭**。
- **残留一处归因混淆（新记录 IR2-19）**：`pm path` 的 bare catch（:144）仍在，把「设备离线」与「未装 TalkBack」合并为 `talkbackApk=''`。talkback 模式下会以「设备未安装 TalkBack」退出 6（:146）——退出码正确但日志归因可能误导；normal/large-font 下流程继续，紧接着的 `settings get` 会以 EnvironmentError 退出 6，无后果。仅日志精度问题，退出码分类不受影响，无需改动（见④）。

### 3. `restore()` 逐项尽力

- **覆盖面与 `apply()` 写面一一对应**：apply 改 `reverse`（:174）、`font_scale`（:175）、`stay_on_while_plugged_in`（:180）、talkback 模式的无障碍两项（:182-183）或 wasTouchOn 时的 `accessibility_enabled=0`（:186）；restore 的 `attempt` 依次覆盖 `font_scale`（:160）、`stay_on`（:161）、a11y 两项（受 `a11yTouched = TALKBACK_ON || wasTouchOn` 守卫，:162-165）、`reverse --remove`（:166）、可选卸载两包（:167）。顺序与原实现一致；恢复顺序（先 services 后 `accessibility_enabled`）未变，无障碍两项在 normal+wasTouchOn 场景由 S9b 实证恢复。
- **原值未设置 → `settings delete`**：`restoreSetting`（:72-75）对 null 调 `settings delete`，恢复「未设置」语义；S9/S9b/SIGINT 演练的假 adb 调用序列实证 null 原值走 delete、有值走 put 回原值。
- **SIGINT 处理器不可能抛异常**：handler 为 `restore(); process.exit(130)`（:169），restore 每项都被 `attempt` 的 try/catch 包住，Error 与 EnvironmentError 均被吞并打日志。实证：假 adb 在 `wm dismiss-keyguard` 挂起 30s 期间向运行器发 SIGINT → 退出码恰为 130，恢复逐项执行（`settings delete system font_scale`、`settings delete global stay_on_while_plugged_in`、`reverse --remove`、`adb uninstall` 两包全部出现在调用序列），无堆栈无崩溃。若 restore 可抛，将走 uncaught 路径（退出 1 + 堆栈），与实测不符。
- **失败项有日志、其余项不挡**：S8b（恢复阶段 put 全被拒）打出两行 `恢复现场失败（font_scale）`、`恢复现场失败（stay_on_while_plugged_in）` 且 `reverse --remove` 仍执行成功；S9b（仅 font_scale delete 被拒）打出 `恢复现场失败（font_scale）`，其后的 `delete stay_on`、`put secure enabled_accessibility_services`、`put secure accessibility_enabled 1`、`reverse --remove` 按序执行（假 adb 调用日志逐条比对）。
- **无「设备停留被改动状态且日志看不出」的路径**：进程存活时 restore 必经（finally :300 / SIGINT :169）且逐项留痕；SIGKILL/断电进程死亡是恢复不了的固有边界，但「现场原值」行（:156）已先打印、README 明确按它手工还原（README:43）；apply 之前（含 harness 阶段）失败时设备未被改。每项改动都可从日志复原。
- 微瑕（不立发现项）：SIGINT 二次触发会对已恢复项（reverse 已移除、包已卸载）打出多余失败行，退出码仍 130；`apply()` 的 EnvironmentError 包装后出现重复括号文案（adb detail 自带「（设备是否中途离线…）」外层又拼「（现场原值见上方 [adb] 行）」）——S8 实录可见，纯观感。

### 4. `describe()` 与退出码 6 路径

- `describe()`（:195-201）在 summary 组装处（:290）被调，位于主 try 内：设备离线时抛 `EnvironmentError` → :298 捕获 → `exitCode = exitCode || 6`（此前已判定的 4/2/3/5 不被覆盖，0 则置 6）→ finally restore → `process.exit(6)`。此时 summary JSON 不落盘、无 `RESULT FAIL (6)` 行（见 IR2-20）——对「跑完却连设备状态都读不出」的运行判 6 合理，且不会把失败运行写成 PASS 报告。
- 全部退出码 6 路径盘点：无 adb/`devices` 失败（:137）、设备数不符（:139）、talkback 缺包（:146）、准备阶段 EnvironmentError（:217）、apply/`waitTouchExploration`/describe 的 EnvironmentError（:298）。与 README 6 的枚举一致；`EXIT_ORDER` 语义未破坏，S3 实证同轮命中 2 与 5 时取 2。

### 5. 证据完整性与规约侧

- **CODE 绑定有效**：被测提交 0156d87 复算 `--code-digest TASK-002` = `1d4d144c…`；`0156d87..6417645` 在 allowed_paths 内零改动，故证据（绑 0156d87 日志 + 1d4d144c 摘要）对当前 HEAD 同样有效，绑定无缺口。
- **日志支持记录的结论**：`git: 0156d87…（工作区干净）`、230 行、36+14+4、失败 0 跳过 0、写入增量一致、`RESULT PASS`、`command` 字段与 `run-integration.mjs` 实际参数（含 `--continue`）一致、`environment` 注明「被测提交 0156d87（服务器工作克隆，工作区干净）」与日志 `repo: /home/fhdev/fh-android-work` 相符。
- **我的独立复跑**（全新克隆、6417645）：集成 36+14+4 全过无跳过、写入增量一致、RESULT PASS、退出 0；排练 normal 4/4。结果与证据一致。
- **cases 未越权**：只声明 AC-003/004/005；AC-401 未声称（note 注明「AC-401 需 device 层」）。`specs/acceptance.json` 中 AC-003/004/005/401 仍 `specified`、`evidence` 仍空。
- **规约侧未动**：SPEC/TASKDEF 摘要与 CHG-005 冻结值一致；TASK-002 仍 `in_progress`（specs/tasks.json），`evidence` 仍只列 integration 一份；note 新增段（第 3 轮 verdict=ready、IR2-16/17 已在 0156d87 处理、恢复逐项尽力、重绑 0156d87/CODE 1d4d144c…、IR2-18 待 device 层、第 4 轮待出）逐句与本轮核查事实一致。检查器自测 3 项失败与前两轮同归因（tools/ 夹具过期，非阻断）。
- 符号链接门禁：`apps/android`、`tests/android` 无符号链接；无排练产物入 `evidence/`；新证据 log 无凭证字面量。

### 6. 回归面与既有发现状态

- `apps/android/app`、`apps/android/core-api` 在 `0de702c..0156d87` 零改动（`git diff` 空）；`apps/android` 全目录本轮零触碰；集成运行器 `run-integration.mjs` 在 `098afdc..0156d87` 零改动。第 2/3 轮对源码与演练的结论原样沿用。
- **IR2-06 仍 open（预期内，非阻断）**：切片边界备注仍未落 `specs/slices/001-family-access.md`，待办在 tasks.json note——随下一次批量规约变更。
- **IR2-18 仍 open（本轮不可能关闭）**：亮屏/锁屏真机行为仍只经读码推演，待 device 层证据时确认。
- IR2-14/15 关闭状态不变（本轮未触碰相关面）；第 1/2 轮 resolved 项无回归（相关文件零改动）。

## ③ 无真机演练表（本机，自写假 adb + 假 gradle）

假 adb 按环境变量扮演现场（`FHFAK_DEVICES` 设备表、`FHFAK_FAIL_GETPROP`/`FHFAK_FAIL_SETTINGS_PUT`/`FHFAK_FAIL_RESTORE_FONT_DELETE`/`FHFAK_NO_TALKBACK` 失败注入、settings 状态落盘使 `get` 随 `put`/`delete` 变化），每条调用原样记录；假 gradle 立即退出 1 且不产结果文件。运行器一律经 `--gradle <假gradle>` 传入，全程未启动真 Gradle（日志 `gradle: /tmp/fhr4/bin/fake-gradle`、`[fake-gradle] …` 行为证）。

| # | 场景 | 关键命令/注入 | 退出码（期望） | 关键日志 |
| --- | --- | --- | --- | --- |
| S1 | 无设备 | 设备表空 | 6（6） | `✗ 需要恰好一台在线设备，当前：[]` |
| S2 | 两台设备、未指定序列号 | `FH1/FH2` 双在线 | 6（6） | `✗ 需要恰好一台在线设备，当前：["FH1","FH2"]` |
| S10 | `--serial` 不在设备表 | `--serial NOPE` | 6（6） | 同上设备列表行 |
| S3 | 两台设备 + `--serial` 在线 → 越过设备检查进入全流程 | `--serial FH1`，normal | **2**（2） | `[adb] 设备: FH1, FH2 …`、`[api] 服务监听 http://127.0.0.1:13464`、`[gradle] exit 1`、`[junit] ✗ 结果缺失`、`[db] ✗ 写入量不符：patients`、`RESULT FAIL (2)`（2 压 5 实证） |
| S4 | talkback 模式、未装 TalkBack | `pm path` 失败注入 | 6（6） | `✗ 设备未安装 TalkBack（com.google.android.marvin.talkback）：talkback 模式不能名不副实地降级运行…` |
| S5 | 未知模式 | `--mode bogus` | 1（1） | `✗ 未知模式 bogus`（未触 adb） |
| S6 | 排练 talkback | `--rehearse --mode talkback` | 1（1） | `✗ JVM 排练开不了 TalkBack：talkback 模式只能上真机`（未起 Gradle） |
| S7 | **准备阶段离线**（IR2-17 正题） | `getprop` 全部失败注入 | **6（6），无堆栈** | 单行 `✗ adb shell getprop ro.product.model 失败: error: device offline（设备是否中途离线…）`；grep `Trace|    at ` 计数 0 |
| S8/S8b | **apply 阶段离线**（IR2-17 正题） | `settings put` 全部失败；S8b 另播原值 font_scale=1.0/stay_on=3 | **6（6），无堆栈** | `✗ 设备设置未成功：adb shell settings put system font_scale 1 失败…`；恢复阶段照跑：`put system font_scale 1.0`、`put global stay_on 3`（两行 `恢复现场失败（…）`）+ `reverse --remove` 成功 |
| S9/S9b | **恢复单项被拒，其余项照常恢复** | 仅 `delete system font_scale` 被拒；原值 a11y=1 + 服务已设 | 2（2） | `RESULT FAIL (2)` + `[adb] 恢复现场失败（font_scale）`；假 adb 序列实证其后 `delete global stay_on`、`put secure enabled_accessibility_services com.example.svc/.Svc`、`put secure accessibility_enabled 1`、`reverse --remove` 全部执行；`[adb] 设备当前开着无障碍服务…临时关闭` 行在位 |
| S11 | **SIGINT**（apply 中段挂起时发 SIGINT，含 `--uninstall`） | 假 adb 挂在 `dismiss-keyguard` 30s | **130**（130） | 恢复逐项执行：`delete font_scale`、`delete stay_on`、`reverse --remove`、`uninstall` 两包；无堆栈无崩溃 |

共 13 次运行（S8b/S9b 为修正播种接线后的补跑），退出码全部符合期望；S3/S8/S9/S9b/S11 按预期在本机启动内嵌 PostgreSQL 夹具。演练后 `git status --porcelain` 恒 0 行（产物全在 gitignore 的 build 目录与 /tmp）。

## ④ 发现清单（新发现自 IR2-19 起）

| ID | severity | blocking | 位置 | 一句话 |
| --- | --- | --- | --- | --- |
| IR2-19 | info | 否 | tests/android/run-device.mjs:144-147 | `pm path` 的 bare catch 把「设备中途离线」与「未装 TalkBack」合并为空串：talkback 模式下会以「设备未安装 TalkBack」退出 6（码对但归因可能误导）；normal/large-font 下无后果（后续 `settings get` 仍以 6 退出）。退出码分类不受影响，无需改动；可攒到下次触碰 run-device.mjs 时把 `pm path` 失败的 stderr 带进日志 |
| IR2-20 | info | 否 | tests/android/run-device.mjs:47,295-298 | 退出码 6（以及 1）的退出路径只打 `✗ …` 行，不打印 `RESULT FAIL (6)`（该行 :295 在主 try 内，EnvironmentError 分支 :298 不经过）；README「每一档各打一行日志」的「档」指 4/2/3/5，故非文档违背，但以 `RESULT` 行为锚的日志消费者须同时看退出码。无需改动；可攒到下次触碰时在 catch 分支补一行 `RESULT FAIL (6)` |

## ⑤ verdict

**ready**（IR2-16/17 确认关闭且经演练实证：确认设备在线后任何 adb 失败均以退出码 6 无堆栈退出，恢复现场逐项尽力且失败项必留日志，SIGINT 退出 130；13 个无真机场景退出码全部符合期望、无一「带堆栈退出」或「设备停留被改动状态而日志无痕」的路径；integration 证据经本机复算与服务器独立复跑双重确认对当前代码有效；生产代码与集成运行器零改动。新发现仅 2 条 info，均无需改动。0156d87 可以上真机。）

同时明确声明：

1. **device 层证据仍缺**：TASK-002 的 required_evidence 仍只有 integration 一份；AC-401 与三模式真机运行（normal/large-font/talkback）、亮屏前置与厂商 ROM 行为均未发生，IR2-18 全部留待真机确认。本轮演练的「设备」是假 adb，不能替代真机。
2. **TASK-002 保持 in_progress**：`specs/tasks.json` 的 status 不得改为 done，直到 device 层证据补齐并复审。
3. **AC 状态不得改动**：AC-003/004/005/401 保持 `specified`、evidence 保持空。
4. IR2-06（切片边界备注）与 tools/ 检查器自测修复继续随下一次批量规约变更处理，非阻断。
5. **仓库与服务器保持干净**：本机仓库除本报告文件外无任何新文件或改动（`git status --porcelain` 为空；演练产物仅在 gitignore 的 build 目录与 /tmp，假 adb/假 gradle/日志均在 /tmp/fhr4）；服务器上一次性克隆已删除，仅保留两份日志 `~/fh-review-task002-4-{integration,rehearse-normal}.log`，未触碰 `/opt/family-health`、`~/fh-android-work`、`~/.gradle/init.d/`。未 commit、未 push。

## ⑥ 审查员身份与绑定值

- 审查员：claude-sonnet-5-5（独立审查代理），独立于实现代理（pi/glm-5.4）。本轮只写了本报告文件，未改动任何代码/测试/规约，未执行 git commit/push。
- 被审提交：实现收尾 `0156d87bc0f9d855bf5d353b7df8ff472b8b91a4`；证据提交 `6417645bedef836b40687cbd9a27e935d9a2e059`（本机 HEAD，工作区干净；服务器裸库顶端一致）。
- SPEC digest：`65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5`（未变）。
- TASK_DEFINITIONS digest：`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`（未变）。
- TASK-002 范围 CODE digest：`1d4d144c5793dc9b4fde297a611604d098b2f96589918ee5d6b84bcf74efe42a`（`python3 tools/check_specs.py --code-digest TASK-002`，与 `evidence/task-002-integration.json` 一致）。
- 演练清单与退出码（均为本审查独立执行）：无设备 6；双设备无序列号 6；`--serial` 不在线 6；双设备 + `--serial` 过检进全流程 2（2 压 5）；talkback 缺包 6；未知模式 1；排练 talkback 1；准备阶段离线 6（无堆栈）；apply 阶段离线 6（无堆栈，恢复失败逐项留日志）；恢复单项被拒 2（其余项照常恢复）；SIGINT 130（恢复含卸载逐项执行）。
- 服务器日志（保留 2 份）：`fhdev@1.15.62.20:~/fh-review-task002-4-integration.log`（230 行，退出 0）、`~/fh-review-task002-4-rehearse-normal.log`（122 行，退出 0）。
- 未验证事项：真机上的全部行为（三模式、亮屏/锁屏、厂商 ROM 对 settings/wm/input 命令的接受度、TalkBack 实际朗读）——按 IR2-18 待 device 层；退出码 6 的真机触发路径（本轮以假 adb 实证分类逻辑，非真机）；`adb uninstall` 对真实设备的副作用（演练中假 adb 恒返回 Success）。

**verdict: ready** —— 仓库除本报告外无任何新文件或改动，服务器仅新增两份日志、一次性克隆已删除。
