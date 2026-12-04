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

独立审查结论、遗留问题：进行中（三项独立审查串行派发，收口时补全）。

当前文件快照及执行证据：进行中（收口时补全）。
