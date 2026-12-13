# tests/android

TASK-002（SLC-001 Android 家庭档案连接首切片，已 done）的测试与证据运行器；设备证据自 CHG-008（DEC-022）起经 TASK-007 出具（`evidence/task-007-device.json`），运行器与设备用例共用。`apps/android` 是 Gradle 工程，两个测试模块经 `settings.gradle.kts` 从这里引入：

| 模块 | 内容 | 任务 |
| --- | --- | --- |
| `api/` | 纯 JVM：MockWebServer 请求形态与错误映射、列表/创建状态机、输入校验（`test`）；对接真实 `services/api`（`integrationTest`） | `:test-api:test`、`:test-api:integrationTest` |
| `apps/android/app` 的 `src/test` | 应用界面层的纯 JVM 单元测试（`app.familyhealth.android.*`，如创建状态的可观察性）；同时存放排练专用的 `RehearsalHooks` | `:app:testDebugUnitTest --tests "app.familyhealth.android.*"` |
| `device/` | Compose 界面用例（调试包 `app.familyhealth.android.debug`）：`Slice001DeviceTest`（家庭档案）、`Slice002DeviceTest`（疑点核对）、`Slice006DeviceTest`（查档、全家搜索、指标与关注），共用 `DeviceTestSupport`。同一份源码既打进设备测试包，也在 JVM（Robolectric）上原样编译执行，用于上设备前的排练 | `:test-device:connectedDebugAndroidTest`；排练 `:app:testDebugUnitTest` |

## 运行

```bash
# 仓库根：真实 services/api（embedded PostgreSQL）+ Android 客户端 JVM 测试
node tests/android/run-integration.mjs            # 默认用 apps/android/gradlew；可用 --gradle / FH_GRADLE 指定

# 设备（真机或 Android 模拟器，DEC-011）：需要 adb 可见设备、JDK 17、Android SDK；设备经 adb reverse 访问本机端口。模拟器 normal 模式作为正式 device 证据（AC-403/404；CHG-008 起由设备验收任务 TASK-007/008 承担，CHG-009 起环境为用户 VPS 上的 Android 10 模拟器、只跑 normal 模式，DEC-023/024）的做法见 docs/device-emulator-runbook.md
node tests/android/run-device.mjs --mode normal        # 字体 1.0，触摸浏览关闭
node tests/android/run-device.mjs --mode large-font    # 字体 2.0，触摸浏览关闭（CHG-009 起不进验收，可选的加严检查，DEC-024）
node tests/android/run-device.mjs --mode talkback      # 字体 2.0 + TalkBack 开启（设备需装有 TalkBack；CHG-009 起不进验收，可选的加严检查）

# JVM 排练（Robolectric）：不需要设备，JDK 17 + Android SDK 即可；先自查同一批用例与界面逻辑
export FH_ROBOLECTRIC_REPO=https://mirrors.cloud.tencent.com/nexus/repository/maven-public/   # 可选：android-all 镜像
node tests/android/run-device.mjs --rehearse --mode normal
node tests/android/run-device.mjs --rehearse --mode large-font
```

### 设备前置

- 真机：Android 10（API 29）及以上，USB 调试已开启并已授权本机（模拟器的前置与启动命令见 docs/device-emulator-runbook.md）；**运行前手动解锁**——带密码/图案的锁屏自动化解不开。运行器会唤醒屏幕、尝试滑开无密码的锁屏，并在 USB 供电期间保持常亮（改的是 `stay_on_while_plugged_in`，结束后恢复原值）；用例开头断言屏幕已亮且未锁定。
- 运行器在准备阶段读取并打印设备来源（`[device] 来源: fingerprint=… sdk=… hardware=… characteristics=… qemu=… avd=… 宿主机KVM=…`，同时写入报告的 `provenance`）：模拟器（`qemu=1`、AVD 名非空）与真机由此可辨；AC-403 的模拟器证据必须附这一行，不得写成真机。
- 跑运行器的机器：Node、JDK 17、Android SDK（platform-tools 与 AGP 需要的 platform、build-tools，许可已接受），并已在 `services/api` 与 `tests/integration` 执行 `npm ci`——服务与数据库就跑在这台机器上，手机经 `adb reverse` 访问 `127.0.0.1:<端口>`（默认 3000，`--port` 可改）。多台设备在线时用 `--serial`（或环境变量 `ANDROID_SERIAL`）指定。
- talkback 模式需要手机装有 TalkBack；用其他读屏服务时以环境变量 `FH_TALKBACK_SERVICE` 指定组件名（`包名/服务类名`）。首次启用 TalkBack 的手机可能弹出教程页：先在系统设置里手动开关过一次再跑。

### JVM 排练不是设备证据

- 排练只回答“用例与界面逻辑在 JVM 上是否自洽”：同一份 `device/` 用例原样跑在 Robolectric 上，连的仍是真实 `services/api` 与全新数据库，写入增量照常核对。它不能证明真机上的触控、系统字体缩放、TalkBack 与截图观感；设备层结论以设备运行（真机或模拟器）为准：AC-403「Android 模拟器」与 AC-404（收纳与核对）是设备验收任务 TASK-007 / TASK-008 的 device 证据口径（CHG-008 / DEC-022，不是功能任务的完成门槛；CHG-009 起只跑 normal 模式，DEC-023/024），AC-401 只认真机（DEC-011）。
- 报告写在 `tests/android/device/build/reports/rehearsal-<mode>.json`（`kind: "rehearsal"`），与设备报告 `device-<mode>.json`（`kind: "device"`）不同名；排练报告不进 `evidence/`。
- 排练开不了 TalkBack：`--rehearse --mode talkback` 直接按用法错误退出（退出码 1），不降级成普通模式。用例开头同样断言“触摸浏览”关闭，TalkBack 开着时设备模式会临时关闭、结束后恢复，排练不碰任何设备设置。
- 排练固定在 API 35（`apps/android/app/src/test/resources/robolectric.properties`）：Robolectric 在 API 36 上要求 Java 21，与仓库锁定的 JDK 17 冲突。
- Robolectric 首次运行要下载 `android-all-instrumented` 运行时镜像，地址经 `FH_ROBOLECTRIC_REPO` → `-ProbolectricRepoUrl` 传入，属环境级配置，不写进仓库。
- 排练专有分支全部收在用例里的 `Rehearsal` 对象，经反射调用 `app.familyhealth.android.RehearsalHooks`（只在 `app` 的测试源码里，设备测试包中不存在）；用例主体不分叉。
- 排练不能操作对话框里的输入框：Robolectric 下 `Dialog` 内的文本框会让 Compose 永不空闲（`AppNotIdleException`，屏幕上的文本框不受影响；排练限制，不是产品问题）。`Slice002DeviceTest` 里“更正数值”的对话框输入在排练中改为经接口完成同一请求并重新进入页面核对显示；“按旧版本写入”的冲突在排练中改走没有输入框的界面路径（改选资料类型的单选对话框），同样经界面的 409 处理。设备执行时（真机或模拟器）都走对话框界面，两条路径的终态断言相同。

- 运行器临时改设备设置（字体缩放、无障碍服务、充电时常亮），结束后恢复原值；原值打印在 `[adb] 现场原值` 一行，进程被强杀时按它手工还原。默认保留已安装的调试包便于手工复查读屏，`--uninstall` 结束后卸载。
- 模式必须名副其实：`talkback` 模式下设备没装 TalkBack 直接失败（退出码 6）；用例开头断言系统“触摸浏览”状态与模式一致（talkback 必须开、其余必须关），不一致即失败而不是降级跑。TalkBack 的实际朗读内容仍需录屏/人工确认，自动化只能证明无障碍树与触控目标。
- 只统计本次运行生成的结果文件（运行前清空结果目录，并按修改时间过滤），重复运行不会把历史结果算进来。
- 两个运行器输出都带 `git:` 行（被测提交、工作区是否干净），日志入证据时据此绑定代码版本。

退出码（两个运行器一致）：0 通过；1 用法错误（或运行器自身异常，带堆栈）；2 结果缺失（含构建失败、没有产出结果文件）；3 有跳过；4 有失败；5 写入量不符（404/401/422/409 路径不得产生写入）；6 环境缺失（无设备、设备中途离线、无 TalkBack、无障碍设置未生效）。多档同时命中时取最严重的一档：4 > 2 > 3 > 5，每一档各打一行日志。

Gradle 自己的退出码不直接外传——构建失败、安装失败与用例失败在 Gradle 那里都是 1，分不清；运行器一律按结果分类，原始码留在 `[gradle] exit N` 一行。结果齐全且没有失败而 Gradle 非零退出时同样按 4 处理。集成运行器带 `--continue`，一个套件失败不会让后面的套件不跑。

## 约束

- 身份为夹具 `ok.<name>` / `revoked.<name>`（见 `tests/integration/harness.mjs`），只验证切片边界，不代表真实登录（DEC-005 未决）。
- 集成测试只认 `FH_API_URL` / `FH_FIXTURES`，由运行器注入；直接跑 `integrationTest` 会响亮失败，不会静默跳过。
- 设备测试的点击走语义动作（与 TalkBack 点按同路径），不依赖触摸注入；TalkBack 的实际朗读不是自动化断言能证明的。
- 每次运行都启动独立的 services/api 与全新数据库并重播夹具，所以三个模式各跑一次运行器即可；设备用例会新建 1 位成员，运行器按写入增量核对（只允许 patients +1），并核对资料终态（上传会话 3 个已归档、资料 3 份在档且版本为 1/3/5、核对用例的数值 4 条已确认、1 条已驳回）。
- 核对用例（SLC-002）的待核对资料经接口准备（`tests/android/api/src/test/resources/report.webp`，替身识别器给出固定候选与数值），界面上的每次改动再经接口核对；上传归档的界面路径由 ac119 覆盖。
- 应用单测与排练结果都不进构建缓存、不做 up-to-date 判断（结果依赖运行器注入的地址与夹具），每次都真跑。
- 设备用例覆盖的每个验收条目（AC-003/004/005、AC-102/110/120，以及复用 AC-401 凭证场景的用例）在 normal 模式全量断言——用例名里的 `ac401_*` 是场景出处，设备口径声明只在证据的 `cases` 字段；large-font / talkback 模式重跑同一批用例，是可选的加严检查，自 CHG-009 起不进验收（DEC-024）。
