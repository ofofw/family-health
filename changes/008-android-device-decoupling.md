# CHG 008 Android 设备验收与功能任务解绑（解阻 TASK-005）、幂等重放读法澄清与解析器口径钉住

变更ID与原因：CHG-008。TASK-004 收口后实现链停在 TASK-002：它的 required_evidence 含 device 层（AC-403 模拟器三模式），而当前没有任何可运行 Android 模拟器的环境（本机不能跑 Gradle，服务器构建机不装模拟器——DEC-020），TASK-005（deps TASK-002 + TASK-003）与 TASK-006 因此前置任务无法 done。用户 2026-12-04 在三个选项（提供模拟器环境 / 改规约 / 先做不依赖的工作）中选定「改规约让 Android 侧先推进」。同批带上三件已登记给「下次规约改动 / 下次触碰 tests/integration」的事项，只重绑一次：(1) IR4-02（TASK-004）：带幂等键写入在回收站资料上的重放读法只在切片通用规则里隐含，明文化并补用例；(2) IR4-04 / IR3-07 / IR10I-01（TASK-004/003/001）：解析器统一后的两处契约外角落行为（非 JSON Content-Type 的合法 JSON 体按 JSON 解析；DELETE 带 application/json 空体照常受理）与 `app.ts` 注释声明一致但无用例钉住，补断言；(3) 模拟器手册与 `tests/android/README.md` 里「TASK-002 设备证据」的归属同步。

用户指令或工程依据：用户 2026-12-04 23:56（+08:00，手机端）回复「2」，所选为主代理同日 21:50 给出的第 2 项。选项与回复的逐字原文如下（IR8R-04：此前只有转述入档，收口时从线程记录取回补记）：

> 1. **提供带 Android 模拟器的环境**跑 AC-403（AVD fh-api35，按 runbook）→ TASK-002 done → TASK-005 解锁。本机不能跑 Gradle，模拟器证据也不能用别的机器的手动测试替代。
> 2. **改规约**（CHG-008）：调整 TASK-005 的依赖或 AC-403 的归属，让 Android 侧先推进。这属于定义变更，需要过就绪审查。
> 3. **先做不依赖上面两项的工作**：
>    - 规约批次：把 SLC-003~006 细化到 ready，顺带澄清 IR4-02 等备查项；
>    - OCR 识别质量试验：需要你备好打码照片并确认费用后，我再用 `delivery: file` 开卡取密钥。

此前同日 19:21，用户对「TASK-002 的 AC-403 设备证据怎么办」回复「2、我在另一台机器上测试了，不需要这台机器联动」（第 2 项为「先不做，TASK-002 挂着（保持 in_progress）」）；另一台机器上的手工测试不联动、不记证据。TASK-004 收口后用户改选上面第 2 项。本批落在选项 2：改的是 AC-403 的归属（TASK-002 → TASK-007）与 TASK-005/006 的完成门槛（去 device，设备义务移到 AC-404/TASK-008），并按选项所述过了就绪审查。DEC-022 与本记录首段里的「改规约让 Android 侧先推进」是选项原文首尾措辞的浓缩，不是逐字引用；`changes/` 不在规约快照内，逐字原文记在此处即可追溯，未回写 DEC-022（回写会再变 SPEC 摘要、再重绑一轮）。独立复核评估授权范围时依据的是主代理任务书里的浓缩转述（reviews/008-readiness-rebind.md §1，记为两份就绪记录的 limitations）；原文第 2 项明写「调整 TASK-005 的依赖或 AC-403 的归属」，与本批改动方向一致。AGENTS.md 规则 6（规约改变须记录、旧证据失效）与 `specs/workflow.md`「需要外部条件时标 blocked，但不阻塞不依赖它的任务」；DEC-011（模拟器口径、来源标注、不冒充真机）保持不变。把同一口径推广到 TASK-005/006 并新立 AC-404/TASK-008，由主代理（AI）按同一依据执行并记入 DEC-022：不这样做，TASK-005 会在自己的 done 门槛上撞到同一个外部条件（required_evidence 含 device，而 SLC-002 没有可执行的模拟器验收用例，AC-119/120 只写「设备验收口径按 DEC-011」）。用户如不同意，可按 DEC-022 的回退说明恢复设备门槛。

原行为与新行为：
- **任务定义**（`specs/tasks.json`）：TASK-002 的 cases 去掉 AC-403、required_evidence 去掉 device（完成门槛 = integration + independent_review）；TASK-005/006 的 required_evidence 去掉 device；新立 TASK-007「Android 模拟器三模式验收（家庭档案）」（SLC-001，cases=[AC-403]，required=[device, independent_review]，deps=[TASK-002]，blocked）与 TASK-008「Android 模拟器三模式验收（收纳与核对）」（SLC-002，cases=[AC-404]，required 同上，deps=[TASK-005, TASK-006]，blocked）。设备用例随功能任务写进 `tests/android/device` 并在 JVM 排练，设备验收任务只负责在模拟器上出 device 证据、修复可读性缺陷并复验。
- **验收**（`specs/acceptance.json`、`specs/slices.json`）：新增 AC-404「Android 模拟器三模式（收纳与核对）」，登记在 SLC-005.cases（与 AC-403 同款：模拟器口径、来源标注、不冒充 AC-401），由 TASK-008 提前执行；AC-119/120 的「设备验收口径按 DEC-011」改为「设备验收按 DEC-011 口径独立为 AC-404，由设备验收任务执行（DEC-022）」。AC-403 文本未改；全部 AC 仍为 specified。
- **决策**（`specs/decisions.json`）：新增 DEC-022（adopted，authority=user）；DEC-011 追加一句修订说明（「作为 TASK-002 的 device 层证据口径」改为由 TASK-007 承担，其余口径不变），状态保持 adopted。
- **幂等重放读法**（`specs/slices/002-intake-recognition-review.md`「观察值与版本」）：明文化——带幂等键的写入（含 requestRecognition、confirmObservations、dismissObservation、createObservation、confirmDuplicate）同键重放只先验证资格与幂等记录仍在，记录未被清除即回放原响应，不因资料之后进入回收站而改判；对象被清除时键记录一并清除，之后同键 404；明文例外只有 completeUpload。与既有 `x-idempotency.deletion`、restoreDocument 重放规则（CHG-007）一致，服务端实现未改。
- **流程与切片文档**（`specs/workflow.md`、两份切片首尾段）：device 层口径补 DEC-022；切片任务清单补 TASK-007/008。
- **代码（实现提交，TASK-001/003/004 范围，仅测试）**：`tests/integration/slc001.test.mjs` 新增「请求体解析口径」用例（text/plain 等类型的合法 JSON 体 201 并可读回；语法错误 400、非对象 422、空体按无请求体 400）；`slc002.test.mjs` 新增「deleteDocument 带 application/json 空体照常受理」；`slc002-review.test.mjs` 新增「幂等重放不因资料进入回收站而改判」（五类带幂等键写入在资料已删除时回放原响应、表快照不变、清除后同键 404）。服务端源码与 Android 代码零改动。
- **非规约文档**：`docs/device-emulator-runbook.md`、`tests/android/README.md` 的设备证据归属改为 TASK-007 / `task-007-device.json`（`.md` 不进代码摘要）。

影响的RQ、INV、SLC、operationId、AC、TASK：不改变任何 RQ/INV 的期望；无 operationId 变化，`openapi.json` 未改（sourceSha256 不变，生成物无需重生成）。新增 AC-404（specified）；AC-119/120 的 then 只改设备验收的归属表述，验收义务经 AC-404/TASK-008 保留。TASKDEF 摘要变化（定义变更：TASK-002/005/006 弱化设备门槛、新增 TASK-007/008），就绪审查记录须重绑并经独立复核。

是否改变共享/删除/费用/首版范围及已有授权依据：不改共享、删除语义、费用与首版范围。设备验收义务不取消、只改归属与时机（从功能任务的完成门槛移到独立的设备验收任务）；真机 AC-401 仍是 SLC-005 发布门槛（`specs/workflow.md`「可试用或发布」门槛未改）。授权依据：用户 2026-12-04 选定选项 2。

数据迁移、兼容、异步任务与回退影响：无数据、无迁移、无契约变化。规约摘要变化一次（`6f0bffd4…` → 见下）；TASKDEF 摘要变化一次（`762973e9…` → 见下）；TASK-001/003/004 范围代码摘要变化一次（`1b8ab15c…` → 见下，仅新增测试）；TASK-002 范围（与 TASK-005~008 共用的 `apps/android/` + `tests/android/`）代码摘要 `2cab66ef…` 不变。回退 = 还原本批两个提交并重新重绑；恢复「设备层为功能任务完成门槛」须用户确认（DEC-022）。

需要重验或失效的证据：
- `reviews/001-slice-readiness.json`、`reviews/002-slice-readiness.json`：重绑到本次 SPEC 与 TASKDEF 摘要，经独立复核（任务定义弱化须由审查员逐项对照 DEC-022 与用户选项，确认没有借机放宽别的门槛）。
- `evidence/task-001-{contract,integration}.json`、`task-003-*`、`task-004-*`：同名重生成（干净检出，同一次运行）。
- `evidence/task-001-review-10.json` → 第十一轮；`task-003-review-3.json` → 第四轮；`task-004-review-2.json` → 第三轮（一次审查出三份报告；旧记录原样保留仅追溯）。
- `evidence/task-002-integration.json`：服务器工作克隆干净检出重跑（代码未变，仅规约快照变化）；`task-002-review-7.json` → 第八轮（兼核定义变更后的证据覆盖与 done 门槛）；TASK-002 转 done。
- `evidence/baseline-check.*`：重跑（EV-SPEC-009）；上一版归档为 baseline-check-008。

独立审查结论、遗留问题：四项独立审查串行派发（均为 claude-sonnet-5-5 via T3 delegate，独立于实现代理；审查员不 commit/push/checkout/stash、不改受跟踪文件，实验只在本机一次性副本或服务器一次性克隆，审查期间主代理不改受跟踪文件），全部 0 阻断。
- **就绪重绑复核**（`reviews/008-readiness-rebind.md`，日志 `evidence/slc-readiness-review-chg008.log`，verdict `rebind_ready`，所审 `b9b27a0`）：规约批次 `c55a2ea` 恰改 9 个文件，openapi.json、services/、tools/ 本体零改动；实现提交 `ff807f2` 仅三个集成测试文件各新增一条用例与 `tests/android/README.md` 一行。TASKDEF 变化逐字段核对（TASK-002/005/006 只去 device 门槛、TASK-002 另去 AC-403，新增 TASK-007/008），未发现借机放宽别的门槛；AC-403/AC-401 原文未动，AC-119/120 的设备义务经 AC-404/TASK-008 显式保留，「可试用或发布」门槛条款未改；推广到 TASK-005/006 按任务书的浓缩转述判为落在选项 2 范围内（逐字原文的二次评估见第 3 项），未触碰 AGENTS.md 规则 2 红线。重绑证据（契约 4/4、集成 43/43）由审查员在干净检出独立复跑一致、逐用例标题与四份日志吻合；副本模拟换新审查记录后门禁 PASS、检查器自测 36/36。非阻断 IR8R-01（TASK-004 备注占位符，已修并加落盘自检）、IR8R-02（`tests/android/README.md:37` 归属，已修）、IR8R-03（runbook 状态表述超前，本提交回改后置 resolved）、IR8R-04（选项原文未逐字入档，已逐字补记于上文）、IR8R-06（EV-SPEC-009 待重跑，本提交重跑后置 resolved）、IR8R-05/07（closed，无需动作）。
- **TASK-001 第十一轮 / TASK-003 第四轮 / TASK-004 第三轮**（`reviews/001-implementation-11.md`、`reviews/003-implementation-4.md`、`reviews/004-implementation-3.md`，共用日志 `evidence/task-004-review-3.log`，所审 `439bc8f`，verdict 均 `ready`）：SLC-001 四操作、SLC-002 操作 1–10 与服务端源码零改动，生成物重新生成逐字节一致；slc001 14 个、slc002 11 个既有用例断言逐字节未动且 15/15、12/12。IR10I-01 / IR3-07 / IR4-04（解析器口径）由 slc001「请求体解析口径」与 slc002「deleteDocument 带 application/json 空体照常受理」新用例钉住（恢复内置解析器、空体当 `{}` 两组变异变红）；IR4-02 的规约澄清与十个带幂等键写入逐操作一致，slc002-review 新用例钉住五类写入的回收站重放、六表快照无新写入与清除后 404（锁前移、清除不清键两组变异变红；仅去掉「清除时标记墓碑」一步用例仍通过——五个重放分支各自的对象存在性检查独立兜底，审查员如实记为正向结果）；独立复跑契约 4/4 + 集成 43/43 与重绑证据逐用例一致。新增一条同源 info（IR11I-01 / IR3-08 / IR4-05）：切片 002 澄清句「对象被清除时其键记录一并清除，之后同键 404」的「对象」若广读覆盖上传会话级键，与 `x-idempotency.deletion` 明文的会话级清除路径有措辞张力；实现与契约一致，留下次触碰规约时把「对象」收紧为「资料」（现在改会再变摘要、再重绑一轮）。
- **TASK-002 第八轮**（`reviews/002-implementation-8.md`，日志 `evidence/task-002-review-8.log`，所审 `cff7ebc`，verdict `ready`、done 门槛满足）：两个版本的 `specs/tasks.json` 程序化逐字段比对，TASK-002 定义变化恰为 cases 去 AC-403、required_evidence 去 device 两处（note 重写不属定义）；审查员对照本记录上文的用户选项 2 逐字原文独立判断——去 AC-403 即「调整 AC-403 的归属」的直接对象，去 device 门槛是其不可分的机械后果，推广到 TASK-005/006 并新立 AC-404/TASK-008 是「让 Android 侧先推进」的成体系落实，设备义务未取消且可逆，不构成借机放宽；「需过就绪审查」已满足；AC-403/AC-401 原文未动，45 个 AC 全部 specified，「不冒充」核对通过（文档无「TASK-002 done = 设备验收通过」表述）。重绑的 integration 证据逐字段核实（无 AC-403 夹带）并由审查员在服务器一次性克隆 `/home/fhdev/fh-rev8` @ `ff807f2` 独立复跑一致（RUNNER_EXIT=0，230 行，36+14+4，RESULT PASS），工作克隆与 `/opt/family-health` 未触碰。副本三情景模拟：换记录 + 翻 done → 门禁 0 FAIL 且检查器自测 36/36；只换记录 → 0 FAIL；只翻 done → 响亮 FAIL「证据规约快照过期」。新增 IR8A-01（runbook §0 的 CHG-006 更新块未被免责句覆盖）、IR8A-02（runbook §2 设备运行器各行未标 TASK-007 归属）、IR8A-03（`tests/android/README.md:3` 未提 TASK-007 复用），均 info，本提交已回改；审查员建议 IR2-18 移交 TASK-007 归档（已执行：`task-002-review-8.json` 置 closed，TASK-007 的 note 承接复验）。

遗留（均非阻断）：
- 用户对本批落地方式（浓缩转述所隐含的四处延伸：AC-403 归 TASK-007、TASK-002/005/006 去 device 门槛、另立 AC-404/TASK-008、真机 AC-401 仍是 SLC-005 门槛）的显式确认，截至本提交尚未答复。两次独立审查（就绪复核、TASK-002 第八轮）均已按选项 2 逐字原文判定落在授权范围内、未触红线；用户如不同意，按 DEC-022 回退说明恢复设备门槛。
- TASK-007 / TASK-008 blocked：等具备 Android 模拟器的环境。TASK-002 的 done 不代表设备验收通过，AC-401/403/404 仍为 specified；AC-403 模拟器三模式、AC-404 模拟器验收均无任何证据。
- info 备查项：切片 002 澄清句「对象」措辞（IR11I-01 / IR3-08 / IR4-05，下次规约批次收紧）；TASK-001：IR9I-01、IR2-02、IR4-04、IR5-04、IR7I-03；TASK-003：IR3-03、IR3-05、IR3T-02、IR3T-04；TASK-004：IR4-05；TASK-002：IR2-05/07/11/19/20（IR2-18 已移交 TASK-007）。
- 主代理在本提交回改的纯文档（IR8A-01/02/03、IR8R-03、evidence/README.md、本记录）未经审查员复核，下次触碰相关文档或 TASK-007 审查时复核。

当前文件快照及执行证据：
- 摘要：SPEC_SHA256 `23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416`（原 `6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7`）；TASK_DEFINITIONS_SHA256 `bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d`（原 `762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd`）；TASK-001 = TASK-003 = TASK-004 范围 code_digest `0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9`（原 `1b8ab15c…`，仅新增测试）；TASK-002 范围 code_digest（TASK-005~008 同值）`2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`（未变）；openapi.json 未改（`sourceSha256` `4053883b…`，生成物与之逐字节一致）。
- 提交链：`c55a2ea`（规约批次）→ `ff807f2`（实现提交，仅测试）→ `b9b27a0`（证据重绑中间态）→ `439bc8f`（就绪重绑独立复核收口）→ `cff7ebc`（TASK-001 第十一轮 / TASK-003 第四轮 / TASK-004 第三轮收口）→ 本提交（TASK-002 第八轮收口 + EV-SPEC-009）。
- `evidence/task-001-{contract,integration}.{json,log}`、`task-003-*`、`task-004-*`：干净检出 `/tmp/fh-clean` @ `ff807f2`（`npm ci`；`npm run build && npm run test:contract` → 4/4；`npm run test:integration` → 43/43 = slc001 15 + slc002 12 + slc002-review 16），三任务共用同一次运行，2026-12-05T00:40:02+08:00，exit 0。
- `evidence/task-002-integration.{json,log}`：服务器工作克隆 `/home/fhdev/fh-android-work` 干净检出 @ `ff807f2`，`node tests/android/run-integration.mjs`（ANDROID_HOME/JAVA_HOME 显式给定），单元 36 + 集成 14 + 应用层 4，失败 0、跳过 0，写入增量 `{patients:7,families:1,memberships:1}` 一致，RESULT PASS，2026-12-04T16:36:28.212Z，exit 0。
- `reviews/001-slice-readiness.json`、`reviews/002-slice-readiness.json`：`spec_digest` / `task_definitions_digest` 重绑；history 各追加 CHG-008 `rebind_ready` 独立复核条目；SLC-001 记录的 findings 追加 IR8R-01~07（IR8R-03/06 随本提交置 resolved，其余已 resolved/closed），limitations 追加授权依据与复核范围说明。
- `evidence/task-001-review-11.json`（EV-TASK-001-REVIEW-11，ready，8 条 findings）、`evidence/task-003-review-4.json`（EV-TASK-003-REVIEW-4，ready，12 条）、`evidence/task-004-review-3.json`（EV-TASK-004-REVIEW-3，ready，6 条）：共用日志 `evidence/task-004-review-3.log`（89 行），2026-12-05T01:33:32+08:00，exit 0。`evidence/task-002-review-8.json`（EV-TASK-002-REVIEW-8，ready，32 条 findings：25 resolved、5 open、2 closed）：日志 `evidence/task-002-review-8.log`（124 行），2026-12-05T01:56:30+08:00，exit 0。旧记录（review-10 / review-3 / review-2 / review-7）绑旧摘要，仅作追溯。
- `specs/tasks.json`：四任务 evidence 引用换为 review-11 / review-4 / review-3 / review-8，备注追加；TASK-002 in_progress → done，TASK-005 blocked → planned（依赖 TASK-002/TASK-003 均已 done）；TASK-007 的 note 承接 IR2-18 复验。定义字段未改（TASKDEF 自 `c55a2ea` 后未变）。
- `evidence/baseline-check.{json,log}`：EV-SPEC-009，`python3 tools/check_specs.py && python3 -m unittest discover -s tools/tests -v`，门禁 FAIL = 0、检查器自测 36/36，2026-12-05T02:12:40+08:00；上一版 EV-SPEC-008 逐字节归档为 `baseline-check-008.{json,log}`。
- 非规约文档同步（不在任何摘要内）：`evidence/README.md`（TASK-001/002/003/004 段与规约检查、归档段）、`docs/device-emulator-runbook.md`（§0、§2 现状速查、§4.3 注释、§8-2）、`tests/android/README.md:3`。

## TASK-006 执行与收口（2026-12-06，DEC-022 新门槛下第一个完成的功能任务）

- **实现**：提交链 `aa3108d`（转 in_progress）→ `c04e267`（首版实现）→ … → `3d25be0`（代码 HEAD；其间合并提交 `7aef077` 并入主代理的 `67e516e`），`git diff bf25f67 3d25be0 -- apps/android tests/android` 27 个文件 +2957/−202：待核对列表（分页、去重、刷新中不追加）与核对页（候选逐项采纳/驳回/改填、数值确认/更正/驳回、全部确认、重新识别不覆盖人工结论）、core-api 核对接口与 409 细分、版本冲突刷新提示、返回刷新与「待核对」入口；`ReviewApiTest`（10）、`ReviewIntegrationTest`（2）、`ReviewQueueViewModelTest`（5）、`Slice002DeviceTest` 与设备测试基类抽取。
- **门槛执行**：完成门槛 = integration + independent_review（DEC-022）。设备用例随任务写入 `tests/android/device` 并在 JVM 排练通过（Robolectric，不是设备证据）；模拟器验收归 TASK-008（AC-404），AC 状态保持 specified。
- **证据**：`evidence/task-006-integration.json`（构建服务器，代码 3d25be0，RUNNER_EXIT=0，46 单元 + 17 集成 + 9 应用单元 = 72，RESULT PASS；排练 normal/large-font 各 6 个用例，作 supporting_logs）；`evidence/task-006-review.json`（EV-TASK-006-REVIEW-1，verdict ready，无阻断项）。
- **独立审查过程**：第一次派发因模型限流中断、未成报告（无 verdict，不计轮次）；审查员中断前写下的中间观察（数值驳回文案无用例、运行器注释与断言不一致、待核对列表「加载更多」竞态与重复键）先经 `6964aee`/`e285eee`/`b297052`/`f3fbecd`/`3d25be0` 修补并重新取证，第二次派发（`reviews/006-implementation.md`，日志 `evidence/task-006-review.log`，所审 `cb36bc1`）完成：7 条声明属实、5 组变异全部红在预言处、独立复跑与绑定证据一致、证据 JSON 逐字段为真。审查员对排练分支的判断：不构成验收期望削弱（被验证的行为链在排练中完整走界面；两处对话框输入由 TASK-008 在模拟器上真实执行）。
- **遗留（均非阻断）**：IR6-01（README 终态描述滞后）随收口提交回改、未经审查员复核；IR6-02（三条无引用字符串资源）、IR6-03（KDoc 错位）、IR6T-01（用例固定索引定位）info open，留待下次触碰 apps/android 代码的批次。两处服务端观察只记录、不在本任务 allowed_paths：`documentDetail` 在 READ COMMITTED 下分语句读取可短暂不一致（测试侧已适配为同时等任务行与资料行）；PATCH 先字段校验再比版本（客户端以 basedOnVersion 的 stale 判断补上「刚被别人改过」提示）。
- **重绑**：TASK-006 改动 TASK-002/005 共用代码范围，两任务原绑 `e408ff3b…` 的证据过期——同批重绑（进行中，随完成补记）。
