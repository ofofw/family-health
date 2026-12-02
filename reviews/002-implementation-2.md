# TASK-002 实现独立审查（第二轮复审，reviews/002-implementation-2.md）

## ① 审查范围与方法

- 被审提交：`9d65ebf8b6c661f11ced6a446388d72928a19e79`（本机仓库 HEAD，`git status` 干净；实现提交 `0de702c11785b8a26717c49633346b929149f2fb`）。`git diff 0de702c..9d65ebf` 仅触及 `evidence/task-002-integration.{json,log}`、`reviews/002-implementation.md`、`specs/tasks.json`——均在 TASK-002 allowed_paths（`apps/android/`、`tests/android/`）之外，代码摘要不受影响（AGENTS.md 规则 7）。
- 第 1 轮审查对象是 `0b17ff8` 的代码内容；本轮以 `git diff 0b17ff8..0de702c`（681 增/175 删，20 个文件）圈定第 2 轮改动面，逐文件审读现源码；`apps/android/core-api/` 在两提交间**零改动**（第 1 轮对 HTTP 客户端/幂等状态机/列表控制器的结论原样沿用）。
- 实现代理（pi/glm-5.4）的说明只作线索；以下每个结论都以本机复算、服务器实跑、逐行读源码或变红演练为准。
- 本机（1 CPU / 961MB，无 Java/Gradle/adb）未运行任何 Gradle/Android 命令，符合任务约束；本机仅做规约门禁、检查器自测、逐文件审读与 grep 核查。

### 实际执行的命令与结果（本机）

| 命令 | 结果 |
| --- | --- |
| `python3 tools/check_specs.py` | PASS，退出码 0；`SPEC_SHA256=65e2ef64…06f5`、`TASK_DEFINITIONS_SHA256=1f825e0a…b21d` |
| `python3 tools/check_specs.py --digest` | `65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5` |
| `python3 tools/check_specs.py --task-digest` | `1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d` |
| `python3 tools/check_specs.py --code-digest TASK-002` | `376756e2cc3598831138f203ab49f7e4df51ed55cda478a8f7f8bcc0d4833d41` |
| `python3 tools/check_specs.py --code-digest TASK-001` | `268fc33a…`（与 tasks.json TASK-001 note 绑定值一致，交叉验证检查器取范围摘要的行为） |
| `python3 -m unittest tools/tests/test_check_specs.py` | 32 项，**1 failure + 2 error**（归因见②-1） |
| 凭证扫描（evidence JSON/log；grep token/secret/password/authorization/bearer） | 仅命中两条**测试用例名**（`access_token_must_be_nonempty_b64token`、`unauthenticated_is_reported_for_revoked_or_garbage_tokens…`）；日志中无任何 `ok.*`/`revoked.*` 字面量（夹具令牌经环境变量注入、不打印） |
| 逐项绑定比对 | 证据 JSON `spec_digest`/`code_digest` 与上两条逐字一致；`reviews/001-slice-readiness.json` 的 `task_definitions_digest` 与 `--task-digest` 逐字一致；证据 `timestamp 2026-12-02T04:26:47Z` 与日志 `时间: 2026-12-02T04:26:47.969Z` 同秒；日志 `git: 0de702c…（工作区干净）`、`RESULT PASS`、36+14+4 计数、`跳过 0`、写入增量与期望一致 |

### 实际执行的命令与结果（服务器，fhdev 用户；全程一次只跑一个 Gradle；未触碰 `/opt/family-health`、`/home/fhdev/fh-android-work`、`~/.gradle/init.d/`）

从裸库新克隆 `~/fh-review-task002-2`（先删旧目录），`git checkout 9d65ebf` → `HEAD=9d65ebf8…e79`、工作区干净；`services/api npm ci && npm run build` OK；`tests/integration npm ci` OK。随后依次：

| 命令 | 退出码 | 关键结果行 |
| --- | --- | --- |
| `node tests/android/run-integration.mjs` | 0 | `git: 9d65ebf…（工作区干净）`；单元 36 / 集成 14 / 应用单元 4，失败 0 跳过 0；`[db] 写入增量 {"patients":7,"families":1,"memberships":1}` 与期望一致；`RESULT PASS` |
| `./gradlew --no-daemon :app:assembleDebug :test-device:assembleDebug` | 0 | `app-debug.apk` 32,310,882 B；`test-device-debug.apk` 2,473,231 B |
| `run-device.mjs --rehearse --mode normal`（FH_ROBOLECTRIC_REPO=腾讯镜像） | 0 | 排练 4 用例，失败 0 跳过 0；`[db] patients+1` 一致；`RESULT PASS` |
| `run-device.mjs --rehearse --mode large-font` | 0 | 同上 4/4 PASS |
| `run-device.mjs --rehearse --mode talkback` | **1** | `✗ JVM 排练开不了 TalkBack：talkback 模式只能上真机`——按用法错误响亮退出，未静默降级 |

服务器日志（保留，共 8 份）：`fhdev@1.15.62.20:~/fh-review-task002-2-{integration,apk,rehearse-normal,rehearse-large-font,rehearse-talkback,drill1,drill2,drill3}.log`。克隆目录审查结束后已删除。

### 变红演练（3 次 Gradle 运行，均在服务器克隆内改→跑→`git checkout --` 还原，未提交；每次结束 `git status --porcelain` 为空）

1. **演练 1**：`CurrentCreate.start()` 注释掉 `current.value = created`（复现第 1 轮发现的真实缺陷形态：创建状态不可观察）→ `:app:testDebugUnitTest --tests "…CurrentCreateTest"`：**4/4 全部 FAILED**（可观察性、防重复发起、同键重试、放弃恢复各自失守），退出码 1。已还原。
2. **演练 2**：同一排练运行里改两处——(a) 删除 `AppBarTitle` 的 `semantics { heading() }`；(b) 把新建页创建按钮 `enabled` 恒置 true。`--rehearse --mode normal`：**ac401 变红**（`Heading is defined && text 家庭病历` assertExists 失败，IR2-03 的断言确实钉住 heading）✓；但 (b) **未使 ac003 变红**——`enabled=false` 单独被去掉时提交仍成功、界面照常导航，「创建档案」节点随屏幕离开而消失，5 秒断言照样通过。这说明该断言钉住的缺陷形态是「状态不可观察 → 永不导航」，而非 UI `enabled` 门单独失效（后者由 `CurrentCreateTest` 的防重复发起用例钉住，见演练 1 第 2 例）。已还原。
3. **演练 3**：只做演练 1 的缺陷形态，跑 `--rehearse --mode normal`：**ac003_ac004 变红**（`ComposeTimeoutException: Condition still not satisfied after 5000 ms`，正是点「创建档案」后按钮不再可点的等待超时——界面停在空闲、按钮仍可点、`LaunchedEffect(success)` 永不触发）。设备用例确实钉住了本轮修复的那个真实缺陷。已还原。

演练同时实证了一条运行器行为：测试失败时运行器退出码取 Gradle 原始退出码 1，而非 README 表中的 4（见 IR2-15）。

## ② 逐项核验结果

### 1. 证据完整性（本机）

三个 digest（SPEC/TASKDEF/TASK-002 CODE）与证据 JSON、就绪记录三方逐字一致（见①表）；证据 JSON 必填字段 id/layer/task/spec_digest/code_digest/cases/command/exit_code/output_path/timestamp/environment 齐全；`output_path` 指向仓库内真实非空日志；`cases` 只声明 AC-003/004/005（未越权声称 AC-401）；`specs/acceptance.json` 四条 AC 的 status 仍为 `specified`、`evidence` 仍空。`evidence/` 目录无任何排练产物（排练报告在 `tests/android/device/build/reports/rehearsal-<mode>.json`，`kind:"rehearsal"`，位于 gitignore 的 build 目录）。检查器自测 3 项失败的归因核实：`tools/tests/test_check_specs.py:184,209` 两处 `(root/'apps/android').mkdir(parents=True)` 无 `exist_ok`，而 `setUp`（第 23-29 行）现在会把真实仓库的 `apps/` 复制进夹具根目录 → `FileExistsError`（夹具过期）；`test_task_status_evidence_note_change…` 在把 TASK-001 改为 planned 后，真实 tasks.json 里 in_progress 的 TASK-002 依赖它，检查器（`check_specs.py:349`）正确报 `TASK-002 前置任务未完成`，而夹具断言 `validate()==[]`（断言过期，检查器行为本身正确；digest 稳定性断言在该行之前已通过）。**结论：检查器无缺陷，属 tools/ 侧测试夹具过期，与 TASK-002 证据有效性无关，不构成阻断**；改 tools/ 需按惯例走规约变更记录，延后到批量规约变更合理。

### 2. 独立复跑（服务器）

全新克隆 `9d65ebf`：集成运行器 PASS（36+14+4，无跳过，写入增量一致）；两个 APK 可组包；三模式排练 normal/large-font 各 4/4 PASS、talkback 退出码 1。我自己的运行里 `:test-api:test`、`:test-api:integrationTest`、`:app:testDebugUnitTest` 三个测试任务均实际执行（仅编译 FROM-CACHE，内容寻址，IR2-11 的记录继续成立）。

### 3. 第 1 轮 13 条发现逐条复核（对照 `git diff 0b17ff8..0de702c` 与现源码）

- **IR2-01 resolved**：`openFamily` 改用 `textFields()[1]`（Slice001DeviceTest.kt:169-172），注释注明首页 [0]=家庭名称、[1]=家庭 ID，与 HomeScreen.kt:96-104/138-151 的字段顺序一致；`connect()` 的 [0]=服务地址、[1]=凭证也与 ConnectScreen 一致——排练 4/4 通过即在这份 Compose 树上实证了索引正确。
- **IR2-02 resolved**：列表末尾固定状态行（FamilyScreen.kt:131-154：`nextCursor==null`→「已显示全部 N 位成员」、`loadingMore`→「正在加载更多…」、否则「加载更多」按钮）；设备用例新增 `Footer{MORE,LOADING,END,GONE}` 状态机、`footer()`（精确匹配「加载更多」与 substring「正在加载更多…」可区分）、`loadMoreUntilSettled()`、`scrollToPatient()`（最多 6 页防死循环）；主用例改为：翻完 25 位断言到底 → 新建后 `await footer()==MORE`（刷新后仅第 1 页）→ 断言新成员不在数据里 → 逐页加载 → 「已显示全部 26 位成员」→ 显示该行。排练两次实证此路径可走通。`loadMore()` 在 `PatientListController.kt:70` 同步置 `loadingMore=true`，状态机无竞态窗口。
- **IR2-03 resolved**：`AppBarTitle`（components.kt:37-39）带 `semantics { heading() }`，五个屏（Connect/Home/Family/PatientNew/Patient）统一使用；ac401 断言 `Heading is defined && 家庭病历`（Slice001DeviceTest.kt:352）。演练 2 证明删掉 heading 该断言必红。
- **IR2-04 resolved**：真机分支 `getUiAutomation(FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)`（Slice001DeviceTest.kt:93），用例开头轮询 15s 并断言「触摸浏览」状态与模式一致、失败消息带已启用服务列表（:94-103），启动前 `am force-stop` 清现场（:105）；运行器侧 talkback 模式没装 TalkBack 直接退出码 6（run-device.mjs:134-136），`apply()` 等待无障碍设置生效、不一致抛 `EnvironmentError`→6（:169-171），结束/ SIGINT 恢复原值并打印现场原值（:138-156）。
- **IR2-05 接受为边界（维持第 1 轮结论）**：核心-api 未改动；本地 `out_of_range` 与服务端 `invalid` 两层各理、文案覆盖、两侧均有测试钉住。
- **IR2-06 仍 open（minor，非阻断）**：幂等键仍只存活于进程内。**切片边界备注尚未落**——`specs/slices/001-family-access.md` 无相关文字，目前只记在 `specs/tasks.json` TASK-002 note（「待记入切片边界备注」）。属规约侧动作，与实现代码无关，同意随下一次批量规约变更补记；在这之前保持 open。
- **IR2-07 接受（维持）**：未改动。
- **IR2-08 resolved**：翻页 `moreError` 面板对 `Unauthenticated` 提供「重新连接」（FamilyScreen.kt:145-152），与首页一致。
- **IR2-09 resolved（余一项移入 IR2-14）**：`home_opening`、`patient_retry_action` 已删（strings.xml diff）；版本目录 `espresso`、`kotlinx-coroutines-android` 已删（libs.versions.toml diff）；`--only-gradle` 全仓无引用（grep 证实），README 的运行说明与实际参数一致。
- **IR2-10 resolved**：共享单例空闲 flow `idleCreateStatus`（components.kt:42-43），`collectStatus()`（CurrentCreate.kt:49-52）在空闲时复用同一 `StateFlow`，不再每次重组新建。`State<Nothing>` 因 `State<out R>` 协变对任意 `T` 可直接赋值，无需强转，类型安全。
- **IR2-11 接受/仅记录（维持）**：我的独立复跑同样只见编译缓存命中，三个测试任务均实际执行；集成任务另有 `doNotCacheIf`（api/build.gradle.kts 新增）与 `upToDateWhen{false}`，`app` 的 Test 任务也整体 `upToDateWhen{false}`+`doNotCacheIf`（app/build.gradle.kts:78-82）。
- **IR2-12 resolved**：`err_bad_response` 不再拼接内部 detail（components.kt:96-97），文案改为通用指引 + 请求标识（strings.xml:73，ErrorPanel 单独展示 requestId）。
- **IR2-13 resolved**：两个运行器都在 Gradle 运行前 `rmSync` 结果目录并按 `mtime >= startedAt` 过滤（run-device.mjs:236-244；run-integration.mjs:112-115,42）。

### 4. 新增内容正确性（逐行审读）

- **`CurrentCreate`（CurrentCreate.kt:19-52）**：`start()` 先写 `current.value` 再 `submit()`，且 `submit()` 同步置 `Submitting` 后才launch 协程——`start()` 返回时状态必已可观察（CurrentCreateTest 第 1 例断言）；`start()` 在 `current.value != null` 时返回 false 且不产生新幂等键（第 2 例，防重复建档的关键门）；`retry()` 委托同一实例，`IdempotentCreate.kt:44,55` 保证仅 Retryable 保留键（第 3 例断言两次 transmit 同键）；`abandon()` 取消任务、清句柄，可再 `start()`（第 4 例）。「卡死」不可达：OkHttp 10s/20s 超时保证 transmit 终有结果，scope 取消则 VM 整体销毁；失败后按钮恢复路径存在（Retryable→重试/放弃，Rejected→返回修改/放弃/重新连接）。UI 两处提交按钮 `enabled = createStatus is Idle`（HomeScreen.kt:115、PatientNewScreen.kt:170），提交后因状态可观察而立即禁用（演练 3 证明设备用例钉住此性质）。与 `IdempotentCreate` 契约一致（start 即 submit，键生命周期语义未变）。
- **`PatientRow`（FamilyScreen.kt:167-184）**：弃 `Card` 改 `ListItem`（headline+supporting），外层 `clickable(onClickLabel=查看档案, role=Role.Button)` + `heightIn(min=56.dp)`——触控目标≥48dp、单焦点（合并语义含称呼+出生日期+操作名+角色，设备用例 ：271-273 断言）；无固定高度容器，字体放大可撑高不截断（真机观感留 device 层）。排练 large-font 4/4 通过。
- **JVM 排练**：界面用例只有一份源码（`app/build.gradle.kts:52` 把 `:test-device` 的 `src/main/kotlin` 加入 app 的 test 源集；真机测试包编译同一目录）；`RehearsalHooks` 只在 `app/src/test`（不在任何 APK 里，真机上 `Class.forName` 落空→`Rehearsal.active=false`），`arg()` 在真机回落到仪器参数、`preconditions()` 的排练分支在真机不执行——无真机路径弱化；`atLeastOneRootRequired=false` 只用于等待/扫描辅助函数，硬断言（assertIsDisplayed/assert 等）仍要求根节点。排练报告 `kind:"rehearsal"`、与真机报告不同名、写在 build 目录、不进 `evidence/`、不进证据 JSON 的 cases。`--rehearse --mode talkback` 双保险：运行器直接退出码 1（run-device.mjs:192，实测验证）+ 用例内 `assertFalse(expectedTalkback)`（Slice001DeviceTest.kt:89）。`robolectric.properties sdk=35` 与 `compileSdk 36`/JDK 17 自洽（README:33 说明：Robolectric 在 API 36 需 Java 21，与锁定的 JDK 17 冲突）；镜像地址仅经 `FH_ROBOLECTRIC_REPO`→`-ProbolectricRepoUrl`→system property 传递，构建逻辑零硬编码（README:23 出现的示例 URL 属环境变量用法说明）。
- **运行器**：`run-device.mjs` 退出码 0/1/2/3/5/6 路径均在代码中坐实；`run-integration.mjs` 三套件统一判定（任一 0 用例→2、任一跳过→3、任一失败→4、gradle 码优先、写入增量→5）。例外见 IR2-15。
- **测试期望未为迁就实现而削弱**：对比 diff，设备用例期望反而更严（新增单焦点断言、按钮禁用断言、末尾状态行断言、`已显示全部 25/26 位成员` 精确计数）；集成与单元期望未动；全部期望可追溯到 `specs/acceptance.json` AC-003/004/005/401 的场景语义（如 404 统一文案、页大小 20、跨家庭不可见、字体 2.0）。

### 5. 规约与卫生

- `apps/android` 主源码无 `println`/`Log.`/TODO/被注释代码；设备用例的 `println` 是排练与真机共用的定位输出（语义树 dump），仅进测试日志，无敏感内容。
- `apps/android` 主源码 UI 文案全部在 strings.xml（除日期/数值经占位符拼接）；设备用例硬编码中文期望文案属测试钉住文案，合理。
- `git check-ignore` 证实 `apps/android/.gradle|build`、`tests/android/*/{build,.gradle,.kotlin}` 全部被忽略——Gradle 运行不会弄脏 `git status`（证据绑定的「工作区干净」可复现）。
- README（tests/android/README.md）模块表、`--rehearse` 用法、「JVM 排练不是设备证据」一节与实际行为逐条相符（我按它跑通了全部命令）；仅退出码表与 IR2-15 的实际行为有一处出入。
- `apps/android/.gitignore`/`tests/android/.gitignore` 覆盖完整；无符号链接；`backup-task002-wip-20261202`（=40afd19）在本地与服务器裸库均在，备查可用。

## ③ 发现清单

| ID | severity | blocking | 位置 | 一句话 |
| --- | --- | --- | --- | --- |
| IR2-01 | major | 否（已修） | tests/android/device/src/main/kotlin/app/familyhealth/device/Slice001DeviceTest.kt:169-172 | openFamily 已改用 textFields()[1]，排练实证索引正确——resolved |
| IR2-02 | major | 否（已修） | FamilyScreen.kt:131-154；Slice001DeviceTest.kt:203-245,300-304 | 列表末尾状态行 + 分页状态机 + 逐页滚动到位，排练两次走通——resolved |
| IR2-03 | major | 否（已修） | components.kt:37-39；Slice001DeviceTest.kt:352 | AppBarTitle 带 heading 语义，演练证明断言钉得住——resolved |
| IR2-04 | minor | 否（已修） | Slice001DeviceTest.kt:93-105；run-device.mjs:134-136,162-171 | 双侧（用例+运行器）校验触摸浏览状态、缺 TalkBack 退出 6、恢复现场——resolved |
| IR2-05 | info | 否 | InputValidation.kt（本轮未改动） | 未来出生日期两层 reason 差异——接受为边界（维持第 1 轮结论） |
| IR2-06 | minor | 否 | specs/slices/001-family-access.md（缺备注）；tasks.json TASK-002 note | 幂等键不跨进程存活的边界备注仍未落规约侧，随下次批量规约变更补记——**仍 open（非阻断）** |
| IR2-07 | info | 否 | HttpFamilyApi.kt（本轮未改动） | 非法 ID 本地 Invalid vs 服务端 404——接受（维持） |
| IR2-08 | minor | 否（已修） | FamilyScreen.kt:145-152 | 翻页 401 面板提供「重新连接」——resolved |
| IR2-09 | info | 否（已修） | strings.xml diff；libs.versions.toml diff | 未用字符串/版本项/--only-gradle 已清；遗留 ui-test-manifest 移入 IR2-14——resolved |
| IR2-10 | info | 否（已修） | components.kt:42-43；CurrentCreate.kt:49-52 | 共享空闲 flow——resolved |
| IR2-11 | info | 否 | 服务器复跑日志 | 编译缓存命中、测试任务实跑——接受/仅记录（维持） |
| IR2-12 | info | 否（已修） | components.kt:96-97；strings.xml:73 | BadResponse 通用文案+请求标识——resolved |
| IR2-13 | minor | 否（已修） | run-device.mjs:236-244；run-integration.mjs:112-115 | 结果目录清空 + mtime 过滤——resolved |
| IR2-14 | info | 否 | apps/android/gradle/libs.versions.toml:32 | `androidx-compose-ui-test-manifest` 全仓无 `.kts` 引用（第 1 轮未列出的残留未用条目），建议下次清理 |
| IR2-15 | minor | 否 | run-device.mjs:241,252；run-integration.mjs:123,131；README.md:42 | 测试失败时运行器以 Gradle 原始退出码（1）退出，而非 README 退出码表中的 4（`exitCode \|\| 4` 先被 gradle 码占据，"4 有失败" 实际不可达；演练 2/3 实测 `RESULT FAIL (1)`+退出 1）。PASS 语义不受影响（0 仍仅当全绿+写入一致），仅退出码分类与文档不符——建议下次 tools/ 侧变更统一（失败强制 4，或 README 改述「非 0 含 Gradle 原始码」） |

## ④ verdict

**ready**（第 1 轮 3 条 blocking 全部修复并经代码审读、服务器实跑与变红演练证实；无 open 且 blocking 的发现。open 项仅 IR2-06，minor 非阻断。）

同时明确声明：

1. **device 层证据仍缺**：TASK-002 的 required_evidence 为 integration/device/independent_review，当前 evidence 列表仍只有 integration 一份（EV-TASK-002-INTEGRATION，本轮已在独立克隆复跑证实）。本审查使用的「排练」是 Robolectric JVM 自查，**不是设备证据**；服务器无 KVM/模拟器/真机，三模式真机运行（normal/large-font/talkback）尚未发生，TalkBack 实际朗读内容仍需录屏/人工确认。
2. **TASK-002 保持 in_progress**：`specs/tasks.json` 中 status 不得改为 done，直到 device 层证据补齐并复审。
3. **AC 状态不得改动**：`specs/acceptance.json` 中 AC-003/004/005/401 的 status 均保持 `specified`、evidence 保持空；集成证据与夹具身份（`ok.*`/`revoked.*`）只证明客户端-服务端行为，不代表真实登录（DEC-005 未决），不代表真机（AC-401 属 SLC-005 场景、由本任务提前执行）。
4. 检查器自测 3 项失败属 tools/ 侧夹具过期（②-1 归因），不阻断本任务，随下一次批量规约变更修复。

## ⑤ 审查员身份与绑定值

- 审查员：claude-sonnet-5-5（独立审查代理），**独立于**实现代理（pi/glm-5.4）。本轮只写了本报告文件，未改动任何代码/测试/规约，未执行 git commit/push；变红演练均在服务器临时克隆内完成并已还原、克隆已删除。
- 被审提交：`9d65ebf8b6c661f11ced6a446388d72928a19e79`（HEAD，工作区干净；实现提交 `0de702c11785b8a26717c49633346b929149f2fb`，两者 allowed_paths 范围零改动）。
- SPEC digest：`65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5`。
- TASK-002 范围 CODE digest：`376756e2cc3598831138f203ab49f7e4df51ed55cda478a8f7f8bcc0d4833d41`。
- TASK_DEFINITIONS digest：`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`（与就绪记录一致，未变）。
- 服务器日志：`fhdev@1.15.62.20:~/fh-review-task002-2-*.log`（integration / apk / rehearse-normal / rehearse-large-font / rehearse-talkback / drill1 / drill2 / drill3 共 8 份；克隆目录已删除）。
- 未验证事项：三模式真机运行及真机观感（触控、系统字体放大真实渲染、TalkBack 实际朗读）；TalkBack 无障碍树在真机厂商 ROM 上的差异；` PatientRow` 触控/字体行为在真机上的最终确认（本轮仅静态审读 + JVM 排练）；IR2-06 切片边界备注（规约侧待办）；tools/ 检查器自测修复（规约侧待办）。
