# TASK-012 设备证据独立审查（EV-TASK-012-DEVICE · AC-405 查档与指标）

- 所审提交：被测代码 **faff35f**（代码摘要 6e844673…，与 77cbf5f 相同）；主仓 HEAD **741d5bd**（证据登记提交，工作区干净）。
- 审查日期：2026-12-15（+08:00）。审查员：独立审查子代理（claude-sonnet-5-5 via T3 delegate），独立于实现代理（主代理）。
- 操作日志：evidence/task-012-review.log（摘要实算、门禁输出、服务器只读核对与清理证明）。
- 性质：device 层证据的独立复核（读原件：日志、运行器 JSON、junit XML、来源四项文件、设备用例源码、运行器源码；不读摘要下结论）。第二轮 reviews/012-android-implementation-2.md 已核实的 Slice006 用例强度（m4 变异）不重复审，只审设备相关性。

## 结论先行

- **verdict: ready**，阻断 **0**，非阻断 **3**（IR12D-01 low、IR12D-02/03 info，均 open 备查）。
- EV-TASK-012-DEVICE 与事实相符：AC-405 的给定/当/则逐项有据；日志、运行器 JSON、junit XML 三方逐项一致；来源四项齐备互证；normal 模式真实生效（无 large-font/talkback 冒领）；7 个用例全部通过、无跳过、EXIT 0。
- TASK-007/008 的「同一次运行复验 AC-403/404（IR11B-01 关闭）」**成立**（依据见 §4）。
- TASK-012 可在登记本审查后转 **done**（登记要点见 §7）；AC-401 真机仍 open（SLC-005 发布门槛，未冒领）。

## 1. 摘要与门禁（/tmp/fh-review-t12 @ faff35f 实算，克隆已删）

| 项 | 复算值 | 与证据比对 |
| --- | --- | --- |
| CODE `--code-digest TASK-012` @ faff35f | `6e84467312b9e3c44b8fa2fb4309943dd9fa0dddaa5b82a1605d5c57e340c17c` | = task-012-device.json code_digest ✔ |
| SPEC `--digest` | `650cdfa116b236fa88104dfa1f1655bde58718f44e452ca4bc8086fbbbea8aed` | = task-012-device.json spec_digest ✔ |
| `git diff --stat 77cbf5f..faff35f -- apps/android tests/android services/api tests/integration` | **空** | 设备用例源与第二轮审查所审 77cbf5f 逐字节一致，未被削弱 ✔ |
| 门禁 `check_specs.py`（无参数，主仓 741d5bd） | **PASS、exit 0、无 FAIL** | ✔ |

## 2. 契约对照（AC-405 给定/当/则 vs 证据）

| AC-405 | 证据 |
| --- | --- |
| given：雾紫视觉，Android 模拟器（emulator 37.3.10 + android-29 default x86_64 r8，AVD fh-api29，宿主机无 KVM） | emulator-version.txt：Pkg.Revision=37.3.10、BuildId=16970787、镜像 Revision=8（r8）、ApiLevel=29、Abi=x86_64、TagId=default ✔；avd-config.ini：AvdId=fh-api29、pixel_5、1080x2340@440、hw.cpu.ncore=2、hw.ramSize=1536、image.sysdir=system-images/android-29/default/x86_64/ ✔；host.txt：`/dev/kvm` 不存在、主机 VM-0-3-opencloudos ✔；boot log：emulator 37.3.10.0 (build_id 16970787)、「x86_64 emulation may not work without hardware acceleration!」、4 行 TCG 特性告警 ✔。雾紫视觉沿用既有界面（前几轮已审） |
| given：家庭已有带已确认观察值与识别正文的资料 | 用例经 API 准备：webp（2 条已确认数值）+ PDF 两页（2 条已确认数值、第 2 页正文含「标本编号」）+ 待归档图片；断言 needsReview=false、`match.field=="page_text" && sourceFileId!=null`、`{pdf:2, webp:1}` 页码映射 ✔ |
| when：患者查报告（关键词、类型、日期） | 关键词：正文命中（带「查看原件第 2 页」入口）与项目名命中（不带来源入口）分开断言 ✔；类型：检验报告空态 + 出院小结只剩 PDF ✔；日期：日精度 2025 命中/年精度 2026 不命中、`起始日期无效`、`起始日期不能晚于截止日期` 两分支 ✔ |
| when：全家搜索并打开命中 | 搜索结果标成员/「待归档」、命中成员称呼 2 条、无结果空态、类型筛选对待归档的排除 ✔；「打开命中」的入档动作经成员查报告段实际点开（webp 行 → 资料页 → 返回后条件与结果仍在）；全家搜索段的命中行只断言了可点语义（onClickLabel「打开这份资料」、Role.Button、「待归档」文案），未实际点开 → **IR12D-01（low，不阻断）** |
| when：指标视图（散点与不可比列表） | 4 分组（单位不同即不同分组）、日精度散点（content-description「散点图：1 个点」、无「不能比较」分区）、年精度分组不画点、按原文列出并说明原因、查看来源页直达第 1 页原件 ✔ |
| when：关注与取消关注 | 关注后「我的关注/已关注 1 项/已关注，点此取消」+ 服务端 listFollows 复核（名称/单位逐项断言）；再点取消后按钮恢复 4 个「关注」+ listFollows 空 ✔ |
| then：normal 模式用例全部通过且无跳过 | `[junit]` 7 个用例失败 0 跳过 0；junit XML failures/errors/skipped=0、tests=7；Gradle「Tests 7/7 completed. (0 skipped) (0 failed)」；RESULT PASS、EXIT(normal)=0 ✔ |
| then：证据标明模拟器来源（四项） | AVD 配置（avd-config.ini）、系统版本与指纹（emulator-version.txt + 日志 `[device] 来源` 行 + device-normal.json provenance）、有无 KVM（host.txt + 来源行 `宿主机KVM=no` + TCG 告警）、启动命令（emulator-start-command.sh.txt + host.txt 里 qemu pid 191904 实际命令行）✔ 四者互相一致 |
| then：不冒充 AC-401 真机 | cases=["AC-405"]；note 明写「模拟器证据只支撑 AC-405，不冒充 AC-401 真机；未覆盖：真机 AC-401」✔ |

normal 模式真实生效：日志 `mode: normal（font_scale=1，TalkBack=关闭）`；现场原值 `font_scale=1.0 / accessibility_enabled=0 / services 未设置`（与施加值相同，运行后恢复为幂等，日志无恢复失败行）；device-normal.json `fontScale=1 / talkback=false / accessibility_enabled=0`；DeviceTestSupport.preconditions 在每个用例前强校验 `fontScale≈1.0±0.01` 与触摸浏览=关闭——模式不能名不副实。无任何 large-font/talkback 验证声称（DEC-024 ✔）。

## 3. 三方一致与归档完整性

- 日志 ↔ 运行器 JSON：`git: faff35f…（工作区干净）`、results 7/0/0、delta patients+1、timestamp 2026-12-14T11:13:37.576Z 逐项一致；运行区间 10:58:08Z–11:13:39Z（≈15.5 分钟，BUILD SUCCESSFUL in 15m）。
- 日志/JSON ↔ junit XML：7 个用例名与 XML 一一对应（Slice001 ×5 + Slice002 ×1 + Slice006 ×1）；JSON「最慢 Slice006 119 秒」= XML 119.049；「7 个用例共 523 秒」= XML testsuite time=523.233（整段挂钟；7 用例 time 合计 479.931，差 ~43s 为用例间安装/准备开销——AGP 对整模块只写一个 XML，与日志「1 个结果文件」相符，→ IR12D-02）。
- 归档：服务器 tar sha256 = `90b19733…`（root 复算，与登记一致）；包内 8 个文件与 evidence 本地副本**逐字节一致**（sha256 8/8，见日志 §4.3）；包内另含 7 份逐用例 logcat。
- logcat 抽查：7 个用例各 started/finished 恰一次（无重跑），单进程 pid 3567，逐用例耗时与 XML 相符（±0.2s）；7 份 logcat 合计 ` E (AndroidRuntime|TestRunner|CRASH)` = 0，Slice006 无 `[fail]/[await]/[touch]`（这三类只在失败时打印）。
- 运行器自身核对比 [db] 增量行更严：终态检查（run-device.mjs:315-325）要求会话 6、资料版本 `1,1,2,2,3,5`、已确认 8 + 已驳回 1——`git show fc3376c` 证实这组数字随 Slice006 一并更新（旧 3/3/4+1 → 新 6/6/8+1，注释明写合计含 Slice006 三份），即本次通过同时钉住了三个设备类的全部写入终态。误判排除：检查并非「硬编码 6 份与 Slice006 冲突」，是新用例加入时的同步更新。

## 4. 复验声明核对（TASK-007/008 · IR11B-01）

**成立**，三件事实 + 一件口径：

1. `git diff --stat 7e6fc4c..HEAD -- tests/android/device/` = 仅新增 Slice006DeviceTest.kt（415 行）；Slice001DeviceTest/Slice002DeviceTest/DeviceTestSupport **逐字节零改动**（7e6fc4c 为 HEAD 祖先，已核实）。
2. 本次运行在新代码上：被测 faff35f 的代码摘要 = 77cbf5f 的 6e844673…（`77cbf5f..faff35f` 代码路径空 diff + 实算同值）；6 个 Slice001/002 用例 6/6 通过、无跳过（XML 逐条点名）。
3. 环境与 12-09 同口径（DEC-023）：同 AVD fh-api29、同镜像 android-29 default x86_64 r8、同 emulator 37.3.10、无 KVM（来源四项在案）。
4. 记录处理合规：12-09 的两份 device JSON（git e7b5668、timestamp 2026-12-09T08:06:30Z、archive_sha256 4dac1b57…、results 6/0/0）**原样未动**；note 只追加带日期的复验句（「2026-12-14 设备复验通过（IR11B-01 关闭）…本记录绑定的 12-09 运行日志不改」），未改写历史运行记录；与 docs/device-emulator-runbook.md §6.2 的登记口径一致。IR11B-01 当前状态 = **resolved**。

## 5. 用例强度（设备相关面；已核实处不重复审）

- Slice006 在设备上实际走通：查档列表（无条件、日期精度标注、命中字段区分）、关键词正文/项目名两种命中、原件第 2 页直达与翻页（下一页禁用/上一页可用）、返回后条件与结果保留、类型筛选含空态、日期筛选含本地校验两分支、打开资料再返回、指标 4 分组、散点、不可比列表（年精度按原文 + 原因说明）、来源页直达、关注/取消关注（含服务端前后断言）、指标空态（「暂无已确认结果」+ 无关注入口）。evidence note 的措辞（「查档列表、全家搜索、原件查看、指标空态与关注」）有据；唯一差距是全家搜索段的「打开命中」只断言语义未点开（IR12D-01）。
- 无「等待凑通过」面：所有等待走 `await/compose.waitUntil`（超时抛 ComposeTimeoutException 并打印语义树），不存在睡眠后直接断言的路径；`awaitSettled` 等的是「已显示全部 N 份」/空态这类终态行，且后续断言均为精确计数/精确文案。
- 无子串误判面：`contains()`（substring）只配 `assertCountEquals` 精确计数使用（如「命中」计数 0、「命中原正文：「」计数 2）；关键互斥文案（空态 vs 结果、日精度 vs 年精度）用 `substring=false` 或字面整句断言。
- 防跳过设计：缺运行器参数时 `assumeTrue` 跳过（会计入 skipped、退出码 3）——本轮 0 跳过即参数真实注入；模式前置断言失败即失败。
- 关键授权路径验证错误实现：外部家庭 404 不泄露（两条 ac005 用例）、无效凭证 401 可修正（ac401）、写入增量与 DB 终态双重核对（404/401 路径不得产生写入）。

## 6. 发现清单

### 6.1 本轮新发现（IR12D-xx）

| ID | severity | blocking | status | 标题 | 要点与建议 |
| --- | --- | --- | --- | --- | --- |
| IR12D-01 | low | 否 | open | AC-405「全家搜索并打开命中」的「打开命中」在设备上只经成员查报告段走通 | Slice006DeviceTest 全家搜索段对命中行只断言可点语义（onClickLabel「打开这份资料」、Role.Button、「待归档」），未点开进资料页；实际点开动作在成员查报告段（webp 行 → 资料页 → 返回）。资料页本身与返回保持已被设备覆盖，全家搜索行的可点语义已按字面钉住，故不阻断；但严格按「当」的措辞，全家搜索入口 → 资料页这一跳未被设备执行。建议下批触碰 Slice006DeviceTest 时补一次「点开全家搜索命中行 → 资料页 → 返回」 |
| IR12D-02 | info | 否 | open | evidence JSON「7 个用例共 523 秒」沿用的是 junit XML 的整段挂钟时间 | XML testsuite time=523.233 含用例间安装/准备开销 ~43s；7 用例各自 time 合计 479.931。引用 XML 原值无错，但「共 523 秒」读作「用例执行合计」会高估 ~9%。建议登记 note 时按「整段设备测试 523 秒（用例合计 480 秒）」表述，或保持引用原值并知悉语义 |
| IR12D-03 | info | 否 | open | host.txt 里 qemu 进程环境 `ANDROID_I_WANT_MY_TCG=unset`，该变量在 qemu 进程环境不可见 | 软件模拟的判定不依赖此变量：boot log 的 TCG 特性告警 + `-accel off` 实际命令行 + 无 `/dev/kvm` 三者独立成立，AC-405 给定的「宿主机无 KVM」不受影响；启动脚本导出变量的行为与证据口径一致。记录备查：后续若复用 host.txt 口径，注明该行是「qemu 进程环境检查」而非 TCG 判据 |

### 6.2 沿袭事项的当前状态

| ID | 当前状态 | 依据 |
| --- | --- | --- |
| IR11B-01 | **resolved** | §4：设备用例源 7e6fc4c 起零改动 + 本次 6/6 通过于摘要 6e844673…（=77cbf5f 代码）+ 同环境口径（DEC-023）；12-09 记录原样、note 只追加日期句 |
| IR11C-01 | open（info） | JVM 层的顶部错误行重试语义（SearchScreen/SearchViewModel），设备用例与设备验收路径不涉及；维持 open，不阻断设备验收 |
| IR11C-02 | open（info） | JVM 层测试闩锁健壮性（SearchViewModelTest），仅影响已红用例的诊断；与设备验收无关，维持 open |
| IR11A-06 | open（移交 TASK-010） | followIndicator 请求体契约缺口属 specs/contracts 与 services/api（TASK-010 台账）；本轮设备运行里关注/取消关注的运行时行为正常（listFollows 前后断言过），缺口是契约文档完备性问题，不波及设备证据 |
| IR2-19/20、IR6T-01 | 沿袭 | 本轮设备运行器路径零改动（77cbf5f..faff35f 空 diff），挂起理由未失效；runbook §6.5 的两处对话框复核属主代理登记动作，非本审查范围 |

## 7. 登记建议（主代理执行；本审查不改 specs/tasks.json）

1. TASK-012 evidence 追加 `evidence/task-012-review.json`（本审查），note 记：独立审查 verdict=ready、阻断 0、非阻断 3（IR12D-01 low open、IR12D-02/03 info open）；随后状态转 **done**（device + independent_review 两层齐备、exit_code 0、cases=AC-405、摘要匹配已实算）。
2. 门禁复跑应保持 PASS（登记后无 FAIL）。
3. IR12D-01（low）留 open：下批触碰 Slice006DeviceTest 时补全家搜索命中行的点开路径；不构成 TASK-012 阻断。
4. AC-403/404/405 的验收状态与 acceptance.json 的登记按 specs/workflow.md 的口径由主代理统一处理；AC-401 保持 specified（真机，SLC-005 发布门槛）。
5. runbook §6.5 的挂起复核项（IR2-19/20、IR6T-01、TextDialog/ChoiceDialog 真实走通）可在登记时一并复核。

## 8. 局限

1. 本审查为只读静态复核 + 服务器只读核对，未在本机重跑任何设备测试（设备运行由用户 2026-12-14 在 VPS 触发，DEC-023/025；审查员不得代跑）。
2. logcat 抽查覆盖：逐用例 started/finished、崩溃级错误行计数、诊断行缺失——未逐行通读 7 份 logcat 全文（合计体量大）；junit XML 与 test-result.pb 为权威结果源，两者一致。
3. 雾紫视觉为给定条件，沿用前几轮审查结论，本轮未做像素级复核；设备层证据不含截屏（本轮全绿，runbook 仅失败时要求截屏）。
4. 「模拟器来源四项」的互证基于归档文件与日志的自洽 + 服务器 tar 逐字节一致；审查员未在 VPS 上独立重放模拟器配置读取（避免写服务器，且 DEC-023 规定主代理不部署测试环境）。
5. 服务器核对期间，一条命令为规避路径空格分词在 /tmp 建过临时清单文件并已于同命令内删除（日志 §4.4 披露）；其余操作全部只读。
6. 变异验证未做：设备用例的强度已由 reviews/012 第二轮 m4（排练红在预言处）+ 本轮源码与终态核对覆盖，设备层重复变异需重跑模拟器，收益不抵成本。
