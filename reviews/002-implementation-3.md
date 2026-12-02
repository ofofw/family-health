# TASK-002 实现独立审查（第三轮增量复审，reviews/002-implementation-3.md）

## ① 审查范围与方法

- 被审提交：`098afdc1c712cf4383ac48f6ed41872edac8964a`（本机仓库 HEAD，`git status` 干净）。第 2 轮（verdict=ready，绑定 `9d65ebf`/CODE `376756e2…`）之后，实现者提交三笔「实现收尾」并重绑 integration 证据：`02296f7`（退出码按结果分类、删未用版本条目、真机亮屏前置、README 口径）、`7631cb1`（测试代码显式 opt-in ExperimentalCoroutinesApi，但 import 写错）、`c59ff24`（修正该 import）、`098afdc`（第 2 轮报告入库 + 证据重绑 c59ff24 + tasks.json note）。
- 增量面 = `git diff 9d65ebf..098afdc`（10 个文件，278 增/104 删）：`tests/android/run-integration.mjs`、`run-device.mjs`、`tests/android/README.md`、`tests/android/api/.../IdempotentCreateTest.kt`、`tests/android/device/.../Slice001DeviceTest.kt`（以上均在 allowed_paths 内）+ `apps/android/gradle/libs.versions.toml`（allowed_paths 内）+ 证据 2 份、第 2 轮报告、`specs/tasks.json` note（运行态字段）。逐文件审读现源码；第 2 轮发现（IR2-01…13）沿用前提单独复核（见②-4）。
- 实现者的演练声称与服务器日志 `~/fh-drill-d{1..6}.log` 仅作对照线索；下列每个结论都以本机复算、独立克隆实跑或变红演练为准。本机（1 CPU/961MB，无 Java/Android SDK）未跑任何 Gradle；构建/测试全部在服务器以 fhdev 身份执行。

### 实际执行的命令与结果（本机）

| 命令 | 结果 |
| --- | --- |
| `python3 tools/check_specs.py` | PASS，退出码 0；`SPEC_SHA256=65e2ef64…06f5`、`TASK_DEFINITIONS_SHA256=1f825e0a…b21d` |
| `python3 tools/check_specs.py --code-digest TASK-002` | `74a0f671fcf0e688c9de6315e0a1563cd544cd16301266e29584b1bbc1b790bf`（与证据 JSON `code_digest` 逐字一致） |
| `python3 -m unittest tools/tests/test_check_specs.py` | 32 项，**1 failure + 2 error**，与第 2 轮完全相同的归因（`apps/android` 夹具 `FileExistsError` ×2 + TASK-002 前置依赖断言），夹具过期、检查器行为正确，未变化不重查 |
| `git diff 0de702c..098afdc -- apps/android/app apps/android/core-api` | **空**（生产代码自第 2 轮被审实现提交起零改动） |
| `git diff c59ff24..098afdc --name-only` | 仅 `evidence/task-002-integration.{json,log}`、`reviews/002-implementation*.md`、`specs/tasks.json` —— allowed_paths 内容在 c59ff24 与 098afdc 之间逐字节相同，日志（c59ff24）与 CODE 摘要（098afdc 复算）可绑同一份代码 |
| `git show 7631cb1` / `git show c59ff24 --stat` | 7631cb1 仅 +2 行（坏 import `import kotlinx.coroutines ExperimentalCoroutinesApi` + `@OptIn`）；c59ff24 仅 1 文件 1+/1-（改为 `import kotlinx.coroutines.ExperimentalCoroutinesApi`） |
| 凭证扫描（新证据 log；grep `ok\.[a-z]`/`revoked\.[a-z]`/eyJ/Authorization/Bearer） | 无命中（夹具令牌经环境变量注入、不打印）；`evidence/` 无排练产物 |
| 逐项绑定比对 | 证据 JSON `spec_digest` 与当前 SPEC 一致；`cases` 只含 AC-003/004/005；11 项必填字段齐全；`timestamp 2026-12-02T05:04:50Z` 与日志 `时间: 2026-12-02T05:04:50.794Z` 同秒；日志 `git: c59ff24…（工作区干净）`、36+14+4、失败 0 跳过 0、写入增量一致、`RESULT PASS`、`exit_code=0` |

### 实际执行的命令与结果（服务器，root 登录、以 fhdev 运行；一次只跑一个 Gradle；未触碰 `/opt/family-health` 工作树、`~/fh-android-work`、`~/.gradle/init.d/`、`/opt` 安装）

从 `/opt/family-health` 克隆一次性目录 `~/fh-review-task002-3`（`-b wip` → HEAD=`098afdc1…`，工作区干净）；从 `~/fh-android-work` 复制 `services/api/node_modules` 与 `tests/integration/node_modules`；`npm run build` 退出 0。随后依次（运行/演练脚本为一次性文件 `~/fh-review3.sh`，结束已删除）：

| 命令 | 退出码 | 关键结果行 |
| --- | --- | --- |
| `node tests/android/run-integration.mjs` | 0 | `git: 098afdc…（工作区干净）`；单元 36 / 集成 14 / 应用单元 4，失败 0 跳过 0；`[db] 写入增量 {"patients":7,"families":1,"memberships":1}` 与期望一致；`RESULT PASS` |
| 演练 1：sed 改 `IdempotentCreateTest` 断言（`小宝`→`小宝drill`）→ 同上 | **4** | `:test-api:test FAILED`；单元 36 失败 1；`--continue` 后集成 14 + 应用单元 4 **照跑全过**；`[gradle] exit 1` 只留日志；`RESULT FAIL (4)` |
| 演练 2：sed 复现 7631cb1 的坏 import → 同上 | **2** | `:test-api:compileTestKotlin FAILED`；单元 0 + 集成 0（`✗ 结果缺失（0 个用例）`）+ 应用单元 4 照跑；写入增量不符（5 档）同被命中但 **2 > 5**；`RESULT FAIL (2)` |
| 演练 3：`@Test` 加 `@org.junit.Ignore`（1 例跳过）→ 同上 | **3** | 单元 36 跳过 1；`[gradle] exit 0`（Gradle 不因 Ignore 失败）；`RESULT FAIL (3)` |
| 演练 4：sed 改 `run-integration.mjs` 期望写入量（patients 7→8）→ 同上 | **5** | 全绿；`[db] ✗ 写入量不符：patients`；`RESULT FAIL (5)` |
| `run-device.mjs --rehearse --mode normal` | 0 | 排练 4 用例，失败 0 跳过 0；写入增量 `{"patients":1,…}` 一致；`RESULT PASS` |
| 演练 5：sed 改 `Slice001DeviceTest.connect()` 的等待文本（`家庭 ID`→`家庭XX`）→ 排练 normal | **4** | 4 用例全部 FAILED（connect 超时）；`[gradle] exit 1` 只留日志；写入增量不符（5 档）同被命中但 **4 > 5**；`RESULT FAIL (4)` |
| `run-device.mjs --rehearse --mode talkback` | **1** | `✗ JVM 排练开不了 TalkBack：talkback 模式只能上真机`——用法错误响亮退出，未静默降级；未起 Gradle |

每次演练后 `git checkout -- .` 还原，`git status --porcelain` 均为 0 行；克隆结束后已删除。实现者日志 `~/fh-drill-d{1..6}.log`（绑定 02296f7）逐份对照：d1 未改动排练 PASS、d2 排练断言失败 4、d3 集成单元失败 4 且 `--continue` 后其余套件照跑、d4 编译错误→结果缺失、d5 talkback 拒绝、d6 全部跳过→3，与我的独立复现全部一致。

## ② 逐项核验结果

### 1. 证据完整性（本机复算 + 服务器独立复跑）

- **CODE 绑定有效**：在被审提交 `098afdc` 上复算 `--code-digest TASK-002` = `74a0f671…`，与 `evidence/task-002-integration.json:6` 逐字一致；`c59ff24..098afdc` 在 `apps/android/`、`tests/android/` 内零改动（见①表），故日志所绑的 c59ff24 与当前代码在任务范围内同内容，绑定无缺口。
- **日志支持记录的结论**：`evidence/task-002-integration.log:4` `git: c59ff24…（工作区干净）`；`:218-220` 单元 36 / 集成 14 / 应用单元 4、失败 0 跳过 0；`:221` 写入增量与期望一致；`:222` `RESULT PASS`；`command` 字段（含 `--continue`）与 `run-integration.mjs:120-121` 实际参数一致。
- **我的独立复跑**（全新克隆、098afdc）：36+14+4 全过、无跳过、写入增量一致、`RESULT PASS`、退出 0——证据对当前代码有效。
- **cases 未越权**：只声明 AC-003/004/005；AC-401 未声称（`specs/tasks.json` 与证据 note 均注明「AC-401 待 device 层」）。`specs/acceptance.json` 中 AC-003/004/005/401 仍 `specified`、`evidence` 仍空。
- **规约侧未动**：`check_specs.py` PASS；SPEC/TASKDEF 摘要与 CHG-005 冻结值一致（第 2 轮起未变）；TASK-002 仍 `in_progress`（`specs/tasks.json`），`evidence` 列表仍只有 integration 一份（required 的 device/independent_review 仍缺，与 in_progress 一致）。
- 检查器自测 3 项失败与第 2 轮逐字相同，沿用其归因（tools/ 夹具过期，非阻断）；新证据 log 无凭证字面量。

### 2. 退出码分类：逐路径推演 + 7 次 Gradle 实证

**run-integration.mjs**（`tests/android/run-integration.mjs`）：

| 退出码 | 路径（行号） | 实证 |
| --- | --- | --- |
| 0 | 全套件有结果、无失败无跳过、写入一致、Gradle 0（:146 `EXIT_ORDER.find(...) || 0`） | 基线复跑 |
| 1 | 运行器自身异常 → `main().catch`（:154；harness 起不来等，带堆栈） | 读码坐实（未构造） |
| 2 | 任一套件 0 用例（:135；编译失败/无结果文件；`run()` spawn 失败也归此，:61-63） | 演练 2 |
| 3 | 任一套件有跳过（:136） | 演练 3 |
| 4 | 任一套件有失败（:137）；或「结果齐全无失败而 Gradle 非零」兜底（:139） | 演练 1 |
| 5 | 写入增量不符（:145） | 演练 4 |

**run-device.mjs**（`tests/android/run-device.mjs`）：

| 退出码 | 路径（行号） | 实证 |
| --- | --- | --- |
| 0 | 同上（:275） | 排练 normal |
| 1 | 未知模式（:203）、排练+talkback（:204）、运行器自身异常（:295） | talkback 排练 |
| 2 | 结果缺失（:264） | 读码坐实（真机无结果文件/构建失败场景无设备未触发） |
| 3 | 有跳过（:265） | 实现者 d6 对照 |
| 4 | 有失败（:266）或 Gradle 非零兜底（:268） | 演练 5 |
| 5 | 写入不符（:274） | 演练 5 同轮命中、被 4 压序 |
| 6 | 环境缺失：无 adb/设备数不符（:130,132）、talkback 模式没装 TalkBack（:138）、`apply()` 抛 `EnvironmentError`（:180,287） | 读码坐实（无真机，见 IR2-18） |

- **`--continue` 未引入误判**：演练 1/2 实证失败/编译错误后其余套件照跑；三个套件各自写独立 JUnit XML，`summarize()` 按运行前 `rmSync` + `startedAt` mtime 过滤（:116-118,43-45），统计仍可靠（演练 2 中 test-api 无结果、app 套件 4 例正常计数）。无「失败套件之后的结果算不到」的窗口。
- **`EXIT_ORDER` 4>2>3>5 合理**：演练 2 实证 2 压 5、演练 5 实证 4 压 5；每档各打一行日志（`[junit]`/`[db]`/`[gradle]`），压序不丢信息。「有失败」最可行动故最优先；跳过（3）通常是写入增量不符（5）的解释，故 3>5 亦合理。
- **README 口径一致**：`tests/android/README.md:48-50`（退出码表、4>2>3>5、Gradle 原始码只留 `[gradle] exit N`、「结果齐全而 Gradle 非零按 4」、`--continue` 说明）与两个运行器源码逐条相符；「构建失败、安装失败与用例失败在 Gradle 那里都是 1」的动机成立（演练 1 的 `[gradle] exit 1` 与演练 5 的 `[gradle] exit 1` 无法区分，但结果分类分得开）。例外一处见 IR2-16（run-device.mjs 头注释落后于 README）。
- IR2-15 确认关闭：失败不再外传 Gradle 原始码（删除了原 `exitCode || gradleCode`），演练 1/5 实测 `RESULT FAIL (4)` 而非 1。

### 3. 亮屏/锁屏逻辑（无真机，以读码为主；真机行为列为未验证）

- **运行器侧顺序与恢复**：`apply()` 在 reverse → font_scale 之后执行 `KEYCODE_WAKEUP` → `wm dismiss-keyguard` → `stay_on_while_plugged_in=7`（run-device.mjs:170-172），全部收进 try，任一 adb 失败抛 `EnvironmentError`（:180）→ `main` 捕获置退出码 6（:287）→ **finally 仍执行 `device.restore()`**（:288-291），「apply 失败也恢复」在代码上成立。`7` = AC|USB|无线全部供电源，USB 接电脑场景正确。
- **原值记录/恢复**：`origStayOn = getSetting('global','stay_on_while_plugged_in')`（:145），进入 `[adb] 现场原值` 行（:148）；恢复走 `restoreSetting`（:152）：原值为 null → `settings delete`（:66），恢复「未设置」语义（framework 默认即不常亮）；有值 → put 回原值。与 font_scale/无障碍三项同一模式，SIGINT 分支同样恢复（:161）。
- **用例侧**：`preconditions()` 真机分支先 WAKEUP + dismiss-keyguard（经 UiAutomation shell 命令，Slice001DeviceTest.kt:97-98），再 5 秒轮询 `PowerManager.isInteractive` + `KeyguardManager.isKeyguardLocked`（:101-102），超时后**硬断言**失败，文案带「带密码的锁屏只能手动解开：请解锁手机后重试」与现场值（:103-106）。断言失败 = 用例失败（exit 4），不是跳过或降级。
- **不会悄悄削弱测试**：排练分支不执行这些命令（:90-92），排练照旧（实证：演练 normal 4/4 PASS）；真机分支的断言只加前置、不减断言。带密码锁屏不会被绕过——`wm dismiss-keyguard` 在 shell 权限下只能滑开无密码锁屏，安全锁屏只会弹出解锁界面（bouncer），`isKeyguardLocked` 仍为 true，断言照样响亮失败；即便某设备上该命令行为异常，`!isKeyguardLocked` 断言是兜底，测试不可能在锁屏状态下静默开跑。此论断的前半句基于 AOSP dismissKeyguard 语义读码，**真机上未实证**（见 IR2-18）。
- **TalkBack 副作用**：命令在启用 TalkBack **之前**执行（apply 顺序 :170-175；用例侧重复执行时 TalkBack 已开，但 WAKEUP/dismiss 是 shell 命令、不走触摸注入，TalkBack 不拦截）；无障碍状态校验（:107-116）与 `FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES`（:95）未动。

### 4. 回归面与记录项

- **第 2 轮结论可沿用**：`apps/android/app` 与 `apps/android/core-api` 在 `0de702c..098afdc` 零改动（`git diff` 空）；`apps/android` 全目录本轮只动 `libs.versions.toml`（删 1 行），不影响生产行为。IR2-01…13 中以源码/演练为准的结论原样沿用。
- **7631cb1 fix-forward 可接受**：坏 import 从未成为任何证据的绑定对象（证据直接重绑 c59ff24）；运行器当场按退出码 2 拦下（我在独立克隆用同一形态的 sed 复现：同样 `compileTestKotlin FAILED`、同样退出 2）；c59ff24 只改那一行（1 文件 1+/1-）。
- **无同类漏网**：全仓 `.kt` grep 实验性 API——`ExperimentalMaterial3Api` 五处 Screen 均已有 `@OptIn`；`kotlinx-coroutines-test` 实验 API（`UnconfinedTestDispatcher`、`TestCoroutineScheduler.advanceUntilIdle`）集中在 `IdempotentCreateTest.kt`，类级 `@OptIn`（:25）覆盖两处用法；无 `runTest`/`TestScope` 等其他裸用。
- **IR2-14 关闭**：`androidx-compose-ui-test-manifest` 行已从 `apps/android/gradle/libs.versions.toml` 删除，全仓无引用（grep `test-manifest` 无命中）。
- **IR2-15 关闭**：见②-2（源码 + README + 演练三方一致）。
- **IR2-06 仍 open（预期内，非阻断）**：`specs/slices/001-family-access.md` 仍无「幂等键只存活于进程内」边界备注（文件中幂等相关文字仍是服务端语义），待办仍只记在 `specs/tasks.json` TASK-002 note——等下一次批量规约变更，与本轮增量改动无关。

## ③ 发现清单

| ID | severity | blocking | 位置 | 一句话 |
| --- | --- | --- | --- | --- |
| IR2-16 | minor | 否 | tests/android/run-device.mjs:12-13 | 头注释退出码行与 README 新口径不同步：「1 用法错误」未提「（或运行器自身异常，带堆栈）」，6 的列表只写「adb 失败」未含「无障碍设置未生效/设备设置未成功」（README.md:48 共享表已含）。纯注释滞后，行为与 README 一致；建议下次触碰 tests/android 时对齐 |
| IR2-17 | info | 否 | tests/android/run-device.mjs:133-134,142-145 | `prepareDevice()` 只有首个 `adb devices`（:130）与 `pm path`（:136）有保护，其间/其后的 `getprop`/`wm size`/`settings get` 裸调——设备在准备阶段中途断开会以未捕获 Error → `main().catch` 退出 1（带堆栈）而非 6。0de702c 起已如此，本轮未加重；读码推演，未实机复现 |
| IR2-18 | info | 否 | Slice001DeviceTest.kt:97-106；run-device.mjs:168-172 | 真机亮屏前置整体未经真机验证（无设备）：`wm dismiss-keyguard` 只能滑开无密码锁屏、带密码锁屏断言必失败的论断基于读码；锁屏前置失败归为 4（用例失败）而非 6（环境）但文案带指引，可接受；非 USB 供电（Wi-Fi adb/拔线）时 stay_on 不生效、用例中途熄屏也会以 4 响亮失败、不会静默——全部留待 device 层证据时确认 |

## ④ verdict

**ready**（增量改动可靠、integration 证据对当前代码有效：退出码分类经 7 次 Gradle 演练逐档实证、坏 import 的 fix-forward 干净、生产代码零改动、证据三重绑定无缺口；无 open 且 blocking 的发现，新发现仅 1 minor + 2 info。）

同时明确声明：

1. **device 层证据仍缺**：TASK-002 的 required_evidence 仍只有 integration 一份（本轮在独立克隆复跑证实其有效）；AC-401 及三模式真机运行（normal/large-font/talkback）、亮屏前置的真机行为均未发生，本轮 IR2-18 记录的读码结论须在真机上确认。
2. **TASK-002 保持 in_progress**：`specs/tasks.json` 中 status 不得改为 done，直到 device 层证据补齐并复审。
3. **AC 状态不得改动**：AC-003/004/005/401 保持 `specified`、evidence 保持空；集成证据只证明客户端-服务端行为，不代表真实登录（DEC-005 未决）或真机。
4. IR2-06（切片边界备注）与 tools/ 检查器自测修复继续随下一次批量规约变更处理，非阻断。

## ⑤ 审查员身份与绑定值

- 审查员：claude-sonnet-5-5（独立审查代理），独立于实现代理（pi/glm-5.4）。本轮只写了本报告文件，未改动任何代码/测试/规约，未执行 git commit/push；变红演练均在服务器一次性克隆内完成并逐次还原（`git status --porcelain` 恒 0 行），克隆与运行脚本已删除。
- 被审提交：`098afdc1c712cf4383ac48f6ed41872edac8964a`（本机与服务器裸库 wip 顶端一致，工作区干净）；实现收尾 `02296f7`/`7631cb1`/`c59ff24`，`c59ff24..098afdc` 在 allowed_paths 内零改动。
- SPEC digest：`65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5`（未变）。
- TASK_DEFINITIONS digest：`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`（未变）。
- TASK-002 范围 CODE digest：`74a0f671fcf0e688c9de6315e0a1563cd544cd16301266e29584b1bbc1b790bf`（`python3 tools/check_specs.py --code-digest TASK-002`，与 `evidence/task-002-integration.json` 一致）。
- 演练清单与退出码（均为本审查独立执行，非转录实现者声称）：未改动集成运行 0；排练 normal 0；单元断言失败 4（`--continue` 后其余套件照跑，`[gradle] exit 1` 只留日志）；坏 import 编译失败 2（2 压 5）；@Ignore 跳过 3（Gradle 原始码 0，仍按 3 拦下）；期望写入量不符 5；排练断言失败 4（4 压 5）；排练 talkback 1（未起 Gradle）。0/1/2/3/4/5 七档中六档有实测，6（环境缺失）无设备不可触发，仅读码坐实。
- 服务器日志（保留 9 份）：`fhdev@1.15.62.20:~/fh-review-task002-3-{build,integration,rehearse-normal,drill1,drill2,drill3,drill4,drill6,drill7}.log`；对照用实现者日志 `~/fh-drill-d{1..6}.log`（未改动）。
- 未验证事项：三模式真机运行及真机观感（触控、系统字体放大、TalkBack 朗读）；`KEYCODE_WAKEUP`/`wm dismiss-keyguard`/`stay_on_while_plugged_in` 在真实设备与厂商 ROM 上的实际行为（含安全锁屏不绕过、Wi-Fi adb 场景）；退出码 6 全部路径；带真机后需按 IR2-18 复核亮屏前置。
