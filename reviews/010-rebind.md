# CHG-010 收口批重绑复核（SLC-001 / SLC-002 就绪重绑、SLC-006 翻 ready 后换绑、TASK-001/003/004 增量核证）

- 所审提交：**ddb3e59**（全 SHA `ddb3e592b08b8ccb0e11e9baeb42055fc2ca09d9`，主仓 HEAD；开始时工作区干净）
- 审查员：claude-sonnet-5-5 via T3 delegate（独立于实现代理）
- 开始时间：2026-12-11T04:09:19Z（12:09:19+08:00）；结束时间：2026-12-11T04:33:00Z（12:33:00+08:00）
- 审查日志：evidence/slc-readiness-review-chg010-rebind.log（任务书指定的 `slc-readiness-review-chg010.log` 已存在且为 SLC-006 第一轮就绪审查的已提交日志，未覆盖，见局限）

## 结论先行

- SLC-001 `verdict: rebind_ready`
- SLC-002 `verdict: rebind_ready`
- SLC-006 翻 ready 后两次换绑（db69c03、2abb344）：`ok`
- TASK-001 `verdict: ready`（重绑与增量核证范围；第十三轮独立审查记录待出——任务书申报的中间态，note 已如实声明）
- TASK-003 `verdict: ready`（同上；第六轮待出）
- TASK-004 `verdict: ready`（同上；第五轮待出）
- 阻断项数：**0**；非阻断项数：**4**（IR10R-01~04，全部 info/low 文档精度类）

无任何行为条款需要重审：SLC-001 四操作与其引用组件逐字节未变；SLC-002 仅 listDocuments 按 SLC-006 既有两轮审查通过的契约追加搜索能力，切片文件只加指路句；既有 45 条 AC 原文未动。

## 逐项核实

### 1. SLC-001 / SLC-002 就绪重绑复核（做法—观察—结论）

**做法**：git diff 7e7c8b2..ddb3e59 逐文件核对切片文件与 acceptance.json；对 openapi.json 与 tasks.json 用 Python 做结构化 deep-compare（从 `git show` 提取两版 JSON，按 operationId / schema 名 / 参数名逐对象比较，不依赖行级 diff）；对照 reviews/001-slice-readiness.json 与 reviews/002-slice-readiness.json 最后一条 history 的逐条声称。

**观察**：
- SLC-001 切片文件：空 diff，零改动 ✓。
- SLC-002 切片文件：恰 +2 行（listDocuments 默认行为由 SLC-002 定义、搜索由 SLC-006 细化、不带条件行为不变的指路句）✓。
- listDocuments 的变化与 SLC-002 记录所述逐项吻合：追加 3 个可选查询参数 q/dateFrom/dateTo（`required:false`，引用插在 Cursor/PageSize 之前、IncludeDuplicatesFilter 之后）✓；description 追加搜索段 ✓；x-invariants +INV-008 ✓；x-requirements +RQ-007 ✓；tags +SLC-006 ✓；200 响应 DocumentSummary 追加可选键 match（$ref SearchMatch，required 列表未变）✓；200 examples 由 `page` 变 `page, search`，既有 page 示例逐字节未变 ✓。
- 其余 20 个既有操作逐字节未变 ✓；既有 42 个 Schema 中 41 个逐字节未变（唯一变化是 DocumentSummary 的 match 追加）✓；既有 17 个 parameters 定义全部逐字节未变（记录写「7 个」——见 IR10R-02；listDocuments 的 9 个既有参数引用原位未动）。
- acceptance.json：纯追加 +445/−0；AC 45→66，新增 AC-405、AC-601~620；既有 AC 逐对象比较零变化 ✓。
- tasks.json：TASK-001~008 的 8 个定义字段（title/slice/requirements/cases/allowed_paths/required_evidence/depends_on/blocking_decisions）逐字段未动 ✓；变化仅运行态——TASK-001~006 的 evidence+note、TASK-007/008 的 status+evidence+note，与记录所述（「evidence 指针、note 与 TASK-007/008 status」）一致 ✓；TASK-009~012 为纯新增。
- 契约顶层 info.version 0.2.1→0.3.0、title/description、tags、x-slices 有 CHG-010 批次级变化（记录未声称其未变，changes/010 有载）。

**结论**：两份记录最后一条 history 的事实声称除两处文字精度问题（IR10R-01、IR10R-02）外全部属实。**SLC-001 `rebind_ready`、SLC-002 `rebind_ready`**；重绑触发因子核实为且仅为 SLC-006 批次（新增任务 + listDocuments 搜索扩展 + 契约元数据），无行为条款需要重审。

### 2. SLC-006 翻 ready 后的两次换绑（做法—观察—结论）

**做法**：`git show db69c03` 核对翻 ready 提交构成；在一次性克隆检出 db69c03 实算 `--digest`；对 2abb344 前后两版 openapi.json 做剥离 examples 的 deep-equal、示例载荷归一化比较与包裹状态清点；核对生成物 diff 与 reviews/006-slice-readiness.json 的 history/limitations。

**观察**：
- db69c03 恰改 3 个文件：specs/slices.json（SLC-006 status specified→ready + 新增 review 指针）、specs/slices/006-search-and-trends.md（第 3 行状态句一行替换）、reviews/006-slice-readiness.json（新登记记录）——恰为「状态 + 状态句 + 就绪记录指针」✓。
- 在 db69c03 检出上实算规约摘要 = `bae697a327c12e90dfff05fe0bf0c088137d8f959b62f622d75fe8f133a5749b`，与记录绑定值及第二轮审查干跑预告值逐字节一致 ✓（提交链父指针 81edd3d→db69c03→5d5f045→2abb344→ddb3e59 核实无误）。
- 2abb344：剥离 examples 后新旧 openapi 深度相等 ✓；示例载荷归一化后完全一致（示例值未变）✓；包裹状态变化恰 5 处，与申报的五个操作/示例名一一对应（listIndicators 200 page、getIndicatorResults 200 results、listFollows 200 list、followIndicator 201 created、unfollowIndicator 200 remaining，全部裸值→value 包裹）✓；生成物 diff 恰 1 行（sourceSha256 4eb2760e…→cf2c2e5e…）✓。
- reviews/006-slice-readiness.json 在 ddb3e59 的换绑：顶层 spec_digest bae697a3…→650cdfa1…，history 追加第 4 条（reviewer 标「主代理（契约示例格式修正后换绑；独立复核待 CHG-010 重绑复核）」），limitations 追加「契约示例格式修正……由主代理执行，未经就绪审查员复核；独立复核见 CHG-010 重绑复核报告」——**如实写明未经审查员复核** ✓。其第 4 条 history 对格式修正的三个技术声称（剥离 examples 深度相等、示例值未变、生成物仅 sourceSha256 一行变化）均经我独立复核成立。

**结论**：`ok`。

### 3. TASK-001/003/004 增量核证（做法—观察—结论）

**做法**：git diff 7e7c8b2..ddb3e59 限定 allowed_paths（services/api/、tests/integration/）；生成物结构比对；在一次性克隆 `/tmp/fh-review-chg010-a`（`git clone` 主仓 → checkout ddb3e59，Node v24.22.3，机器 1 CPU）实算三个摘要并完整执行 `npm ci`（tests/integration 与 services/api）→ `npm run build` → `npm run test:contract` → `npm run test:integration`；逐字段比对六份证据记录与日志。

**观察**：
- 范围内代码变化恰为 `services/api/src/http/contract.generated.json` 一个文件 ✓（5131+/1−，唯一删除行是 sourceSha256，纯追加）。
- 生成物：operations 21→26（新增 5、零删除）；既有 21 个操作中 listDocuments 为本批契约的有意扩展；**另有 4 个既有操作**（completeUpload/deleteDocument/restoreDocument/removeDuplicate）各纯插入 68 行——生成器 deref 内联的 DocumentSummary 新可选键 match（additive，无删改、无行为性变化）；「既有 21 个操作形状不变」的措辞对生成物不精确（IR10R-03），对源契约（除 listDocuments 外 20 个操作不变）成立。
- 摘要实算（干净检出、构建前）：SPEC=650cdfa1…、TASKDEFS=21d9cda9…、CODE（TASK-001/003/004 同值）=fd438e97…——与六份记录字段逐字节一致 ✓。
- 实跑结果：build 输出 `26 operations, source cf2c2e5e570a…`，构建后 `git status --short` 为空（**生成物可重现**）✓；契约测试 4/4 ✓；集成测试 43/43、约 66 秒、退出 0 ✓。IR9R-05（夹具收尾竞态）本次**未触发**——fast shutdown 正常收尾，无假失败；与 changes/010 §8「本次重跑未触发」一致。
- 集成日志 43 个 ✔ 用例标题与 7e7c8b2 的日志逐条相同（仅时长不同），与 note「逐用例标题与 CHG-009 重绑时相同」一致 ✓。
- 六份记录：id/layer/task/cases/command/output_path/exit_code 相对 7e7c8b2 逐字段未变，变化仅 spec_digest/code_digest/timestamp/environment/note ✓；integration timestamp 11:58:10+08:00 与日志 finished 时刻一致；contract timestamp 11:57:09+08:00 与日志 started 相符；三任务 contract.log 三份逐字节相同（共用一次运行），integration.log 同 ✓；日志头记 `/tmp/fh-clean @ 2abb344988b57cc…`（= 2abb344 全 SHA）✓。
- 首跑失败日志 chg010-contract-attempt1-failed.log：2026-12-11T11:51:23+08:00 起跑，tests 4 / pass 3 / fail 1，失败项为「运行时 Ajv 接受契约全部示例」拒绝 listIndicators 200 示例 page（`must be object`，examples 内为裸值），CONTRACT_EXIT=1——与 note、changes/010 §8/§9 描述逐点相符 ✓。
- 三任务 note 的 CHG-010 句：提交号（2abb344、5d5f045、2e0d704 等历史句）、摘要前缀（650cdfa1…、fd438e97…、0ffddea6…）、数字（4/4、43/43、15+12+16）逐项属实 ✓；均如实声明「独立审查记录另行换绑（第十三/六/五轮）待出」「review-12/5/4 绑旧摘要，仅作追溯」。
- 附带核对（佐证门禁归类）：TASK-002/005/006/007/008 五份运行记录相对 2abb344 仅 note+spec_digest 变化 ✓（深度审查归另一审查员，不在本报告范围）。

**结论**：TASK-001 `ready`、TASK-003 `ready`、TASK-004 `ready`——六份运行证据真实、新鲜、可复现，note 与 environment 陈述属实；独立审查层绑旧摘要属任务书申报的中间态，待第十三/六/五轮登记，不构成阻断。

### 4. 门禁与文档（做法—观察—结论）

**做法**：在 ddb3e59 运行 `python3 tools/check_specs.py` 与 `python3 tools/tests/test_check_specs.py`；读 check_specs.py 的证据/就绪检查逻辑对 FAIL 逐条归因；核对 changes/010 §7~§9、evidence/README.md 的 CHG-010 段、TASK-001/003/004 note 与八份审查记录的绑定值；用 git show 对五份 Android/设备记录做字段级核对。

**观察**：
- 门禁 exit 1，共 **22 行 FAIL，全部来自八份绑旧摘要（f5766001ea16…）的独立审查记录**，无其他类别：`证据规约快照过期` ×16（TASK-001~008 各 2 行——done 任务对 evidence() 调用两次，每份过期记录产出 2 行）+ `缺当前代码证据` ×6（TASK-001/003/004 各 2 行——其 review 记录还绑旧代码摘要 0ffddea6cd35… ≠ 当前 fd438e97e4d3…）。八份记录为 tasks.json 当前指针：task-001-review-12、task-002-review-10、task-003-review-5、task-004-review-4、task-005-review-chg009、task-006-review-2、task-007-review、task-008-review。SLC-001/002/006 三份就绪记录顶层均已绑 650cdfa1…（006 记录在 ddb3e59 换绑），门禁对三者无 FAIL。中间摘要值（424c7ba1…、e7443698…、bae697a3…）不出现在任何绑定字段，仅在就绪记录 history 与 changes/010 §7、evidence/README 的溯源文字中出现——「只留在就绪记录 history」就绑定语义成立（changes/010 与 evidence/README 作为文档提到它们，属申报本身）。
- 检查器自测：Ran 36 tests，**FAILED (failures=1)**；失败项为 `test_baseline`（对仓库副本断言 `validate()==[]`，其错误清单恰为上述 22 条中间态 FAIL），其余 35 项通过。与 IR8R-05 先例同型：中间态下该测试按设计失败，非检查器缺陷；changes/010 §9 已申报 EV-SPEC-013 在增量审查登记后重跑。
- changes/010 §7：650cdfa1…、21d9cda9…、中间值处置、SLC-006 两轮 ready、SLC-001/002 做重绑复核——逐项属实 ✓。§8：IR6R-01~07 处置、IR6R2-01~03 延后、SLC-001/002 附带结论覆盖到 e7443698…、其后两次换绑未经审查员复核交本报告核对、示例修正经过与失败日志路径——与提交与文件实况一致 ✓；「IR9R-05 本次重跑未触发」与我的独立复跑一致 ✓。§9：门禁 FAIL 归类声明与实跑一致 ✓；**提交链一行漏列 5d5f045**（db69c03 与 2abb344 之间；§9 其他句子有提及该提交）——IR10R-04；EV-SPEC-013 待登记后重跑（申报中，非缺陷）。
- evidence/README.md CHG-010 段：提交号（df94149→db69c03→2abb344、5d5f045）、摘要前缀（650cdfa1…、21d9cda9…、fd438e97…、f5766001…、6fa53977…）、数字（契约 4/4、集成 43/43 = 15+12+16、21→26 纯追加、首跑 3/4、八份独立审查记录绑 f5766001…）逐项核对属实 ✓。
- 已知遗留 IR9R-05：本次复跑未出现收尾假失败；若后续复跑出现同类假失败，按该条口径判断（响亮失败、不放过断言），不据此判 blocked——本次无需适用。

**结论**：门禁 FAIL 归类与申报完全一致；文档事实核对通过，两处文字精度问题记入发现清单。

## 发现清单

| ID | severity | blocking | 位置 | 问题 | 最小修法 |
|----|----------|----------|------|------|----------|
| IR10R-01 | info | 否 | reviews/001-slice-readiness.json history 末条 | 把 SLC-001 第四个操作写成 `getFamily`，契约中不存在该 operationId（实际为 `getPatient`；同记录 scope.operations 字段正确） | 随下次触碰该记录时把括号内改为 createFamily/createPatient/listPatients/getPatient |
| IR10R-02 | info | 否 | reviews/002-slice-readiness.json history 末条 | 「7 个既有 parameters 定义逐字节未变」数字不符：既有 parameters 定义为 17 个且全部未变（listDocuments 的 9 个既有参数引用未变）；7 恰是新参数定义的个数，疑为笔误。实际状态强于声称，不影响结论 | 改为「17 个既有 parameters 定义（含 listDocuments 的 9 个既有引用）逐字节未变；新增 7 个」 |
| IR10R-03 | low | 否 | evidence/task-001/003/004-contract.json note CHG-010 句（同句亦见 5d5f045 提交信息） | 「生成物……既有 21 个操作形状不变」对生成物不精确：completeUpload/deleteDocument/restoreDocument/removeDuplicate 四个既有操作的生成块各因 deref 内联 DocumentSummary 的新可选键 match 纯插入 68 行（additive、无删改），listDocuments 本身亦有行为性新增；该句对源契约（除 listDocuments 外 20 个操作不变）成立 | 把该句改为「纯追加；既有 21 个操作中仅 listDocuments 有行为性变化，另 4 个操作的响应 schema 因内联 DocumentSummary 的新可选键 match 而纯追加」 |
| IR10R-04 | info | 否 | changes/010-search-and-trends-spec.md §9 提交链行 | 提交链「db69c03（SLC-006 翻 ready 与就绪记录）→ 2abb344（契约示例格式修正与生成物）」漏列中间提交 5d5f045（生成物首次重生成）；§9 末句「首跑失败（5d5f045，契约 3/4）」有提及，链行不完整 | 链行在 db69c03 与 2abb344 之间补「5d5f045（生成物重生成）」 |

## 局限

- 本审查只读；复跑与换绑核对均在一次性副本进行（克隆 `/tmp/fh-review-chg010-a`、提取副本 `/tmp/fh-rev-work`，结束时已删除）；未在主仓运行 npm 或 build；结束时主仓 `git status --short` 只应出现本报告两份新产物。
- **日志文件名偏差**：任务书指定的 `evidence/slc-readiness-review-chg010.log` 已存在（SLC-006 第一轮就绪审查的已提交日志，116 行）。为不覆盖既有证据，本审查日志落为 `evidence/slc-readiness-review-chg010-rebind.log`。
- 审查进行期间主仓工作树出现并行 Android 侧审查员的未跟踪产物（如 reviews/010-android-rebind.md），非本审查产出；本报告全部事实核对以 git 跟踪内容（`git show ddb3e59`/diff）为准，未读取该文件作为依据。
- TASK-002/005/006/007/008 的深度审查归另一位审查员：本报告对五份运行记录仅做字段级核对（note+spec_digest 变化）以佐证门禁归类，未复核其运行真实性。
- 未重审 SLC-006 的语义质量（两轮就绪审查已覆盖）；对格式修正仅核对「纯格式」这一申报，未重评五个新操作的语义。
- 「slc001 15 + slc002 12 + slc002-review 16」的拆分沿既有日志口径核到总数 43 与用例标题不变，未逐文件重新归组。
- 未做「模拟换新八份审查记录后门禁归零、自测 36/36」的副本演练：22 行 FAIL 已逐条归因到 8 份记录（`test_baseline` 的错误清单同源），归零是算术推论；EV-SPEC-013 重跑由主代理在登记后执行并申报。
- 集成复跑一次通过，无法据此估计 IR9R-05 竞态的触发概率；仅确认「本次未触发」与失败机制归因沿用第九轮已核实的链路。
