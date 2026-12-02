# tests/android

TASK-002（SLC-001 Android 家庭档案连接首切片）的测试与证据运行器。`apps/android` 是 Gradle 工程，两个测试模块经 `settings.gradle.kts` 从这里引入：

| 模块 | 内容 | 任务 |
| --- | --- | --- |
| `api/` | 纯 JVM：MockWebServer 请求形态与错误映射、列表/创建状态机、输入校验（`test`）；对接真实 `services/api`（`integrationTest`） | `:test-api:test`、`:test-api:integrationTest` |
| `apps/android/app` 的 `src/test` | 应用界面层的纯 JVM 单元测试（`app.familyhealth.android.*`，如创建状态的可观察性）；同时存放排练专用的 `RehearsalHooks` | `:app:testDebugUnitTest --tests "app.familyhealth.android.*"` |
| `device/` | Compose 界面用例（调试包 `app.familyhealth.android.debug`）。同一份源码既打进真机测试包，也在 JVM（Robolectric）上原样编译执行，用于上真机前的排练 | `:test-device:connectedDebugAndroidTest`；排练 `:app:testDebugUnitTest` |

## 运行

```bash
# 仓库根：真实 services/api（embedded PostgreSQL）+ Android 客户端 JVM 测试
node tests/android/run-integration.mjs            # 默认用 apps/android/gradlew；可用 --gradle / FH_GRADLE 指定

# 真机：需要 adb 可见设备、JDK 17、Android SDK；手机经 adb reverse 访问本机端口
node tests/android/run-device.mjs --mode normal        # 字体 1.0，触摸浏览关闭
node tests/android/run-device.mjs --mode large-font    # 字体 2.0（AC-401），触摸浏览关闭
node tests/android/run-device.mjs --mode talkback      # 字体 2.0 + TalkBack 开启（设备需装有 TalkBack）

# JVM 排练（Robolectric）：不需要设备，JDK 17 + Android SDK 即可；先自查同一批用例与界面逻辑
export FH_ROBOLECTRIC_REPO=https://mirrors.cloud.tencent.com/nexus/repository/maven-public/   # 可选：android-all 镜像
node tests/android/run-device.mjs --rehearse --mode normal
node tests/android/run-device.mjs --rehearse --mode large-font
```

### JVM 排练不是设备证据

- 排练只回答“用例与界面逻辑在 JVM 上是否自洽”：同一份 `device/` 用例原样跑在 Robolectric 上，连的仍是真实 `services/api` 与全新数据库，写入增量照常核对。它不能证明真机上的触控、系统字体缩放、TalkBack 与截图观感；AC-401 及任何设备层结论仍以真机运行为准。
- 报告写在 `tests/android/device/build/reports/rehearsal-<mode>.json`（`kind: "rehearsal"`），与真机报告 `device-<mode>.json`（`kind: "device"`）不同名；排练报告不进 `evidence/`。
- 排练开不了 TalkBack：`--rehearse --mode talkback` 直接按用法错误退出（退出码 1），不降级成普通模式。用例开头同样断言“触摸浏览”关闭，TalkBack 开着时真机模式会临时关闭、结束后恢复，排练不碰任何设备设置。
- 排练固定在 API 35（`apps/android/app/src/test/resources/robolectric.properties`）：Robolectric 在 API 36 上要求 Java 21，与仓库锁定的 JDK 17 冲突。
- Robolectric 首次运行要下载 `android-all-instrumented` 运行时镜像，地址经 `FH_ROBOLECTRIC_REPO` → `-ProbolectricRepoUrl` 传入，属环境级配置，不写进仓库。
- 排练专有分支全部收在用例里的 `Rehearsal` 对象，经反射调用 `app.familyhealth.android.RehearsalHooks`（只在 `app` 的测试源码里，真机包中不存在）；用例主体不分叉。

- 运行器临时改设备设置（字体缩放、无障碍服务），结束后恢复原值；原值打印在 `[adb] 现场原值` 一行，进程被强杀时按它手工还原。默认保留已安装的调试包便于手工复查读屏，`--uninstall` 结束后卸载。
- 模式必须名副其实：`talkback` 模式下设备没装 TalkBack 直接失败（退出码 6）；用例开头断言系统“触摸浏览”状态与模式一致（talkback 必须开、其余必须关），不一致即失败而不是降级跑。TalkBack 的实际朗读内容仍需录屏/人工确认，自动化只能证明无障碍树与触控目标。
- 只统计本次运行生成的结果文件（运行前清空结果目录，并按修改时间过滤），重复运行不会把历史结果算进来。
- 两个运行器输出都带 `git:` 行（被测提交、工作区是否干净），日志入证据时据此绑定代码版本。

退出码（两个运行器一致）：0 通过；1 用法错误；2 结果缺失；3 有跳过；4 有失败；5 写入量不符（404/401/422/409 路径不得产生写入）；6 环境缺失（无设备、无 TalkBack、无障碍设置未生效）。

## 约束

- 身份为夹具 `ok.<name>` / `revoked.<name>`（见 `tests/integration/harness.mjs`），只验证切片边界，不代表真实登录（DEC-005 未决）。
- 集成测试只认 `FH_API_URL` / `FH_FIXTURES`，由运行器注入；直接跑 `integrationTest` 会响亮失败，不会静默跳过。
- 设备测试的点击走语义动作（与 TalkBack 点按同路径），不依赖触摸注入；TalkBack 的实际朗读不是自动化断言能证明的。
- 每次运行都启动独立的 services/api 与全新数据库并重播夹具，所以三个模式各跑一次运行器即可；设备用例会新建 1 位成员，运行器按写入增量核对（只允许 patients +1）。
- 应用单测与排练结果都不进构建缓存、不做 up-to-date 判断（结果依赖运行器注入的地址与夹具），每次都真跑。
- 设备用例覆盖的每个验收条目（AC-003/004/005/401）在 normal 模式全量断言；large-font / talkback 模式重跑同一批用例，证明字体放大与读屏开启时界面仍可用。
