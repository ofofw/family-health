# TASK-002 实现独立审查（第二轮，reviews/002-implementation.md）

## ① 审查范围与方法

- 被审提交：`1c8481fb520df0f8b596028d0502839946995859`（仓库 HEAD，工作区干净，`git status` 无未提交改动）。
- 审查对象：`apps/android/`（`:core-api` 纯 JVM + `:app` Compose）、`tests/android/`（api/device/两个运行器/README）、`evidence/task-002-integration.json` 与 `.log`。实现代理（pi/glm-5.4）的说明一律不作为证据，所有结论以本人复算、实跑与源码对照为准。
- **本机环境说明**：本机（1 CPU / 961MB）没有 Java（`java: command not found`）、没有 Gradle/adb/Android SDK，因此**本机未运行任何 Gradle 命令**，符合任务约束；本机仅执行 Python 规约门禁与逐文件审读。
- 审查前已读：`AGENTS.md`、`specs/tasks.json`、`specs/acceptance.json`、`specs/slices/001-family-access.md`、`specs/decisions.json`、`specs/domain.md`、`specs/requirements.json`（RQ-001/014）、`specs/design-tokens.json`、`specs/workflow.md`、`specs/contracts/openapi.json`、`evidence/README.md`、`reviews/001-*` 遗留事项。

### 实际执行的命令与结果

**本机（规约与证据核验）：**

| 命令 | 结果 |
| --- | --- |
| `python3 tools/check_specs.py --digest` | `65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5` |
| `python3 tools/check_specs.py --task-digest` | `1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d` |
| `python3 tools/check_specs.py --code-digest TASK-002` | `7bf92e9df8d2446bf1e1a37842bc49b9730305fe6ddf4f18cb4f0ab39cb989a2` |
| `python3 tools/check_specs.py` | PASS（退出码 0，SPEC/TASKDEF 两行 SHA 与上逐字相同） |

三个 digest 与证据 JSON 的 `spec_digest`（逐字相同）、就绪记录 `reviews/001-slice-readiness.json` 冻结的 `task_definitions_digest`（逐字相同）、证据 JSON 的 `code_digest`（逐字相同）一致。另核对：`git diff 0b17ff8..1c8481f` 仅触及 `evidence/` 与 `specs/tasks.json`（均在 allowed_paths 之外，按 AGENTS.md 规则 7 不作废证据，代码摘要不变）。

**服务器（独立复跑，fhdev 用户，未改动 `/opt/family-health`、`/home/fhdev/fh-android-work`、`~/.gradle/init.d/`）：**

```
ssh root@1.15.62.20 "runuser -u fhdev -- bash -c '<JAVA_HOME=/opt/jdk-17 ANDROID_HOME=/opt/android-sdk …>
  rm -rf ~/fh-review-task002 && git clone -q /opt/family-health ~/fh-review-task002
  && git checkout -q 1c8481fb520df0f8b596028d0502839946995859
  (cd services/api && npm ci && npm run build); (cd tests/integration && npm ci)
  node tests/android/run-integration.mjs
  ./gradlew :app:assembleDebug :test-device:assembleDebug'"
```

结果（`RUNNER_EXIT=0`，`APK_EXIT=0`）：

```
git: 1c8481fb520df0f8b596028d0502839946995859（工作区干净）
[junit] 单元（MockWebServer / 状态机 / 输入校验）: 36 个用例，失败 0，跳过 0（4 个结果文件）
[junit] 集成（真实 services/api）: 14 个用例，失败 0，跳过 0（1 个结果文件）
[db] 写入增量 {"patients":7,"families":1,"memberships":1}，期望 {"patients":7,"families":1,"memberships":1}
RESULT PASS
APK_EXIT=0
32311186 app/build/outputs/apk/debug/app-debug.apk
2457587 ../../tests/android/device/build/outputs/apk/debug/test-device-debug.apk
```

复跑日志末尾摘要即上列六行。附加核验：日志凭证扫描（`token|secret|password|authorization` 与 `bearer|ok\.|revoked\.`）仅命中两个**测试用例名**（`access_token_must_be_nonempty_b64token`、`unauthenticated_is_reported_for_revoked_or_garbage_tokens…`），无凭证/密钥泄露。复跑结束已 `rm -rf ~/fh-review-task002`（log 保留在服务器 `~/fh-review-task002.log`）。

### 额外取证（设备测试 Heading 断言求证）

为核实 IR2-03，从服务器 Gradle 缓存解包本项目实际解析的 `androidx.compose.material3:material3-android:1.4.0`（BOM 2025.12.01）AAR，对全部 class 文件常量池做 `grep Heading`：**全库零引用**（`TopAppBarKt`/`AppBarKt*`/所有 lambda 类均为 0）。即 Material3 1.4.0 的 TopAppBar 不自带 `SemanticsProperties.Heading`。

## ② 逐项核验结果

### 1. 证据完整性（本机）

核验了什么：三个 digest 与全量门禁、证据 JSON 字段完备性（对照 evidence/README.md 要求的 id/layer/task/spec_digest/code_digest/cases/command/exit_code/output_path/timestamp/environment）、日志的 RESULT/计数/跳过/写入增量、凭证扫描、被测提交与 HEAD 的范围关系。
看到了什么：全部达标——digest 三项逐字一致；JSON 字段齐全；日志含 `RESULT PASS`、36 单元 + 14 集成、`跳过 0`、`exit_code=0`、写入增量与期望逐字一致；被测提交 0b17ff8（服务器工作克隆、工作区干净），0b17ff8→1c8481f 仅 evidence/specs 变更。日志中 Gradle 任务显示 `UP-TO-DATE`（实现者的克隆复用了热输出）——**测试执行本身从未缓存**（`> Task :test-api:test` 与 `:test-api:integrationTest` 均实际执行；`integrationTest` 任务声明 `outputs.upToDateWhen { false }`），我的独立复跑从全新克隆出发同样 PASS，且编译 `FROM-CACHE` 属内容寻址缓存（源码由提交+锁文件固定），不构成疑点，仅记录在案（IR2-11）。

### 2. 独立复跑（服务器）

核验了什么：全新克隆指定提交、真实 services/api（embedded PostgreSQL）、单元+集成 runner、两个 APK 的构建。
看到了什么：全部成功（见①）。`app-debug.apk`（32.3MB）与 `test-device-debug.apk`（2.4MB）均可产出，说明 `:app` 与 `:test-device` 两个模块在 AGP 8.13.2/Kotlin 2.2.21 下编译链接无误。构建机未被改动，克隆已清理。

### 3. 对照契约逐项审代码

核验了什么（以 `services/api/src/http/routes.ts`、`tests/integration/slc001.test.mjs` 为服务端事实逐条对照）：
- **请求体只编码契约字段**：`HttpFamilyApi.kt:33,39-42` 用 `buildJsonObject` 显式构造，仅 `displayName`（+可选 `birthDate`）；`explicitNulls=false` + `if (birthDate != null)` 保证 null 不落盘。MockWebServer 测试逐字断言请求体 `{"displayName":"小宝"}`（HttpFamilyApiTest:61,72,79）。✓
- **解码忽略未知字段**：`ClientJson` 配置 `ignoreUnknownKeys=true`，测试含 `futureField` 用例（HttpFamilyApiTest:96-102）。✓
- **Idempotency-Key**：客户端 `IdempotencyKeys` 与契约一致——必备（写操作都传）、16–128 字符、`^[A-Za-z0-9._:-]+$`（InputValidation.kt:48-61），测试覆盖长度/字符集/唯一性。服务端 404 与 422 的先后（鉴权→家庭资格 404→键与字段 422→幂等 409）与客户端状态机不冲突。✓
- **错误按状态分类并带 X-Request-Id/violations**：`toApiError`（HttpFamilyApi.kt:117-133）按状态分类，409 按 Error.code 细分 IN_PROGRESS/CONFLICT 并读 Retry-After；requestId 取错误体、缺失时回退响应头（HttpFamilyApiTest:156-161 专测）；422 带 violations。✓
- **404 文案不区分不存在与无权（AC-005）**：客户端单一 `ApiError.NotFound` + 单一文案 `err_not_found`（components.kt:74、strings.xml:68），`ApiError.kt:5` 注释明确禁止区分；集成测试 `ac005_missing_and_unauthorized_are_indistinguishable…` 验证两端行为。✓
- **页大小与游标**：客户端恒发 `pageSize`（默认 20，等于契约 default），游标经 `addQueryParameter` URL 编码（测试断言 `cursor=a%20b%2F%2B%3D`）；列表控制器复用同页大小翻页；服务端游标绑定账号/家庭/页大小（routes.ts:124-127），客户端刷新即弃旧游标。✓
- **鉴权头**：`Authorization: Bearer <credential>`（RFC 6750），凭证按 b64token 字符集预检（Session.kt:14-27，测试覆盖空/空格/中文拒绝）。✓
- **凭证不落盘/不进日志/不进 Bundle**：token 用 `remember`（ConnectScreen.kt:42，明确不进 rememberSaveable）；Session 只存 `AppContainer` 的内存 StateFlow（FamilyHealthApplication.kt:34-39）；`allowBackup=false`（AndroidManifest.xml:7）；全仓无 `Log.` 调用、OkHttp 无日志拦截器。✓
- **debug 明文仅回环、release 无明文**：debug manifest 挂 `network_security_config`（base 禁明文，仅 `127.0.0.1`/`localhost` 放行）；release 无该配置且 targetSdk 36 默认禁明文，`DEFAULT_BASE_URL` release 为空串、debug 为 `http://127.0.0.1:3000`（配合 adb reverse）。✓
- **权限**：仅 `INTERNET`。✓

### 4. 客户端校验镜像

核验了什么：`InputValidation.kt` 与服务端规则（routes.ts + contract 校验）逐条对照。
看到了什么：displayName 码点计数 1–80、必须含非空白字符、不裁剪不修改——与服务端一致（集成测试 `field_violations_are_surfaced…` 验证了空白/超长/80 码点边界）；ID 必须 UUID 形式；幂等键模式一致。**已知差异（出生日期未来值）判定为可接受**，理由见 IR2-05：本地 `out_of_range` 与服务端 `invalid` 分属两层、均为契约 reason 枚举内的值；服务端 `invalid` 的文案"不是有效的日历日期，或晚于今天"已覆盖未来日期语义，即使设备时钟与服务端 UTC 日期跨界、本地放行后服务端拒绝，用户看到的仍是准确文案；且两侧差异都有注释与测试钉住（InputValidation.kt:24-27、InputValidationTest:48、Slice001IntegrationTest:240）。服务端是最终裁判，本地仅即时反馈，不构成契约违背。

### 5. UI 逻辑

核验了什么与看到了什么：
- **会话生命周期**：`AppRoot` 用 `key(current)`（AppRoot.kt:51）按 Session 实例重建整棵导航；断线重连（`container.disconnect()`）回到 ConnectScreen，各屏 401 面板提供"重新连接"。ViewModel 随 key 作用域销毁，不会用旧会话的 API 实例。✓
- **幂等创建门控**：HomeScreen.kt:118 与 PatientNewScreen.kt:176 主按钮 `enabled = createStatus is State.Idle`——Submitting/Retryable/Rejected 下一律不可用；Retryable 只能"重试（同键）"或"放弃"，Rejected 只能"返回修改/放弃"或 401 时"重新连接"；状态机测试逐项验证了同键同载荷重试、被拒后新逻辑创建拿新键、Submitting/Success 中重复 submit 被忽略。✓
- **新建成功后导航**：PatientNewScreen `onCreated` 置 needsRefresh 后 `navigate(PATIENT) { popUpTo(FAMILY) }`（AppRoot.kt:96-103）——新建页出栈、详情在顶、返回回家庭页且列表刷新。✓
- **列表控制器**：晚到响应按 generation 丢弃（refresh 与 loadMore 各自核对 gen）；翻页失败保留已加载内容与游标、重试沿用同游标；他家庭项/页内重复 ID 整页拒收（`fetch` 中显式复核，PatientListController.kt:83-96）；`empty` 仅在"成功空页"后为真（error!=null 时 empty 恒假）；首页网络失败绝呈现为空列表。均有专属单元测试且非同义反复。✓
- 进程死亡丢失幂等键的边界记录为 IR2-06（不阻断，见清单）。

### 6. 可访问性/视觉

核验了什么与看到了什么：全部文字在 strings.xml（仅占位/数值拼接），无硬编码 UI 文案于 `:app`；`SectionTitle` 标 `heading()`、`StatusLine`/错误文字标 `liveRegion=Polite`（components.kt:31-45）；可点元素 `heightIn(min=56.dp)`（按钮）与 `heightIn(min=56.dp)`（列表行，注释含 Material 最小交互区扩展）≥48dp，设备测试另有 dp 断言；无固定高度容器，`heightIn(min)` 允许字体放大撑高，无裁切风险；雾紫/珍珠白配色与 design-tokens.json 逐值一致（#735099/#EEE6F7/#FEFCFF/#F2EFF6/#302B3A/#706779，48dp 约束一致）；404 文案刻意不区分存在性。设备测试点击统一走 `performSemanticsAction(OnClick)`。发现：TopAppBar 标题未加 heading 语义，导致设备测试 ac401 的 Heading 断言在真机必然失败（IR2-03，blocking）。

### 7. 测试质量

核验了什么与看到了什么：
- **单元（36）**：MockWebServer 逐字断言请求形态与错误映射（含 Retry-After、418/500 意外状态、204/非 JSON 的"坏响应不是静默空结果"、无监听端口的 Network 分类）；幂等状态机覆盖全部状态迁移与键生命周期；输入校验覆盖码点/emoji/日历日/未来日/b64token/URL 形态；列表控制器覆盖晚到/失败保留/整页拒收/隔离。**无同义反复**：断言的是契约行为（请求体字节、状态码→类映射、键相等性）而非实现的镜像。**无跳过**：`integrationTest` 任务无 FH_API_URL 时 `doFirst` 响亮失败而非静默跳过；`:test-api:test` 显式排除集成类，单元任务不会假报。✓
- **集成（14）**：对真实 Fastify+PostgreSQL 断言 AC-003/004/005 的客户端可见行为，含撤销/伪造/空 token ×4 操作的 401 矩阵、双家庭成员交叉读取、统一 404、游标 422 而非空列表、并发同键只建一份。夹具不掩盖问题：运行器按数据库写入增量（{patients:7,families:1,memberships:1}）复核"404/401/422/409 路径零写入"，我从写路径逐测试复核了该期望的算法，正确。✓
- **设备（静态审查，无真机）**：匹配器总体稳（输入框按 `hasSetTextAction()` 定位、`waitUntil` 带超时、LazyColumn 按 `hasScrollToIndexAction()` 滚动、行按合并语义定位），三模式参数真实（fontScale 断言、TalkBack 设置写入与恢复、adb reverse、仪器参数注入、恢复现场含 SIGINT）。但发现**三个真机必然失败的缺陷**（IR2-01/02/03，均 blocking）与两个稳健性问题（IR2-04/13）。TalkBack 朗读内容不自动断言、需人工录屏确认——README 与代码注释已如实声明，符合"未安装应用不能声称真机通过"的诚实边界。

### 8. 仓库卫生

核验了什么与看到了什么：`.gitignore` 覆盖 `.gradle/ build/ .kotlin/ local.properties .idea/`；README 与实际行为一致（模块表、运行命令、退出码 0/2/3/4/5 语义与 run-integration.mjs 实现逐条对应、夹具边界与"点击走语义动作"的声明与代码一致）；`run-integration.mjs` 退出码契约实现正确（gradle 退出码优先，其次 2 结果缺失/3 跳过/4 失败/5 写入不符，优先级 `exitCode || x`）；gradle.properties 对 4vCPU 机器的内存限制合理、wrapper 固定 8.14.3 + 官方 sha256。遗留小项：两个未使用字符串、两个未使用版本目录条目、`--only-gradle` 未写进 README（IR2-09，info）。设备运行器存在旧结果 XML 聚合风险（IR2-13，minor）。

## ③ 发现清单

| ID | severity | blocking | 位置 | 一句话 |
| --- | --- | --- | --- | --- |
| IR2-01 | major | **是** | tests/android/device/src/main/kotlin/app/familyhealth/device/Slice001DeviceTest.kt:97-100 | openFamily 向 textFields()[0] 输入 familyId，而 HomeScreen 上 [0] 是"家庭名称"输入框，"家庭 ID"是 [1]——四个设备用例在真机上都会在第一次 openFamily 处失败 |
| IR2-02 | major | **是** | Slice001DeviceTest.kt:164-167（结合 AppRoot.kt:96-103 与 FamilyScreen 的 needsRefresh 刷新） | 新建档案返回后列表只刷新出第 1 页（20/26 项），新建患者按 createdAt 排在末位不在其中，`scrollListTo(name)` + assertIsDisplayed 必然失败 |
| IR2-03 | major | **是** | Slice001DeviceTest.kt:213（断言对象为 TopAppBar 标题） | ac401 断言"家庭病历"带 Heading 语义，但本项目解析的 Material3 1.4.0 全库无 Heading 引用（AAR 常量池 grep 实证），TopAppBar 不自带 heading——断言在真机必然失败 |
| IR2-04 | minor | 否 | tests/android/run-device.mjs:129-133 | talkback 模式写入 TalkBack 服务设置后不校验 `accessibility_enabled==1`/服务实际生效，设备缺 TalkBack 包时模式会静默降级为 large-font |
| IR2-05 | info | 否 | apps/android/core-api/…/InputValidation.kt:35 对照 services/api/src/http/routes.ts:60 | 未来出生日期本地 reason=out_of_range、服务端 invalid 的差异：**可接受**（见②-4 的三点理由），无需修改 |
| IR2-06 | minor | 否 | HomeScreen.kt:53-68、PatientNewScreen.kt:59-75、IdempotentCreate.kt:37 | 幂等键只存活于进程内：结果未定时进程被杀，重提交即新逻辑创建（新键），若首次请求实际已提交可能产生重复对象；进程内 AC-007 场景已覆盖，跨进程持久化超出本切片范围，建议记入切片边界备注 |
| IR2-07 | info | 否 | HttpFamilyApi.kt:59-61 对照 routes.ts:150 | 客户端对非法 ID 本地抛 Invalid，服务端同输入会 404：有意的快速失败（有专测）、无信息泄漏，且 UI 路径上不可达（打开家庭已先本地校验 UUID），仅记录语义差异 |
| IR2-08 | minor | 否 | FamilyScreen.kt:138-140 | 翻页失败面板（含 401）只有"重试"，没有"重新连接"快捷出口；恢复路径须经"切换家庭→首页 401 面板"，建议 moreError 面板复用 Unauthenticated 分支 |
| IR2-09 | info | 否 | strings.xml:24,51；gradle/libs.versions.toml:35,44；tests/android/README.md | 未使用字符串 `home_opening`、`patient_retry_action`；版本目录条目 `kotlinx-coroutines-android`、`androidx-espresso-core` 无引用；`run-integration.mjs --only-gradle` 未写进 README |
| IR2-10 | info | 否 | HomeScreen.kt:82、PatientNewScreen.kt:97 | `create?.state ?: MutableStateFlow(Idle)` 在 create==null 时每次重组新建 flow 实例并触发收集器重订阅；无行为影响，建议提取常量 Idle flow |
| IR2-11 | info | 否 | evidence/task-002-integration.log:45-60；服务器复跑日志 | 两轮集成验证的编译均为 UP-TO-DATE/FROM-CACHE（内容寻址缓存、源码由提交+锁文件固定）；测试任务本身两轮都实际执行且 `integrationTest` 强制不缓存，仅作透明记录 |
| IR2-12 | info | 否 | components.kt:81 | BadResponse 把内部 detail（如"列表返回了 1 项其他家庭的档案"）拼给终端用户，偏技术化；仅在契约破坏（程序缺陷）时出现，后续切片可改为通用文案 |
| IR2-13 | minor | 否 | tests/android/run-device.mjs:144 | 设备运行器聚合 resultsRoot 下**所有** XML，同克隆重复运行会混入上一次的结果文件；建议在 Gradle 运行前清空该目录，与集成运行器的"全新克隆"同等新鲜度 |

阻断性说明：IR2-01/02/03 全部位于 `tests/android/`（TASK-002 allowed_paths 内），修复成本低（索引改正、断言改为"加载更多后查找"、给应用 TopAppBar 标题补 `semantics { heading() }`——后者本身也是 AC-401 读屏可达性的真实改进）。它们不否定集成层证据（该层已两轮独立 PASS），但设备测试代码现状无法在真机产出 PASS 证据，故设备验收不能带着这三条进入。

## ④ verdict

**blocked**（存在 3 条 open 且 blocking 的发现：IR2-01、IR2-02、IR2-03；修复并复审后可转 ready）。

同时明确声明：

1. **device 层证据仍缺**：TASK-002 的 required_evidence 为 integration/device/independent_review，当前仅有 integration（EV-TASK-002-INTEGRATION，本轮已独立复跑证实），`evidence` 列表中也只有这一份；三模式真机运行尚未发生。
2. **TASK-002 不能标 done**：`specs/tasks.json` 中 status 应保持 `in_progress`；本审查（independent_review 层）是第二轮记录，不代表任何验收完成。
3. **AC 状态仍为 specified**：`specs/acceptance.json` 中 AC-003/004/005/401 的 status 均不得改动；集成证据与夹具身份只证明客户端-服务端行为，不代表真实登录（DEC-005 未决）、不代表真机（AC-401）。

## ⑤ 审查员身份与绑定值

- 审查员：claude-sonnet-5-5（经 T3 delegate 作为独立审查代理运行），**独立于**实现代理（pi/glm-5.4）；只写了本报告文件，未改动任何代码/测试/规约，未执行 git commit/push。
- 被审提交：`1c8481fb520df0f8b596028d0502839946995859`（HEAD；代码内容提交为 0b17ff8，两提交间 allowed_paths 范围零改动）。
- SPEC digest：`65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5`。
- TASK-002 范围 CODE digest：`7bf92e9df8d2446bf1e1a37842bc49b9730305fe6ddf4f18cb4f0ab39cb989a2`（TASK_DEFINITIONS digest `1f825e0a…`，与就绪记录一致，未变）。
- 本轮冻结时间：2026-12-02；服务器独立复跑日志：`fhdev@1.15.62.20:~/fh-review-task002.log`（克隆目录已删除）。
