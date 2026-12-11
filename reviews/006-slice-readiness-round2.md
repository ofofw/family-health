# CHG-010 SLC-006 就绪复审第二轮（IR6R-01~07 处置核对 + 修订对抗检查）

- 审查角色：独立审查员（与实现代理分离），第二轮只读复审。仓库受跟踪文件零改动，仅新建本报告与 `evidence/slc-readiness-review-chg010-round2.log`；不提交、不推送、未启动子代理、未调用委派工具。干跑模拟在 /tmp 一次性副本上进行并已删除。
- 所审 HEAD：`5524091`（main；工作区受跟踪文件无改动）。相对第一轮（`df94149`）的增量：`bf818d0`＝第一轮报告归档（仅 reviews/006-slice-readiness.md 与 evidence 日志两个非规约文件），`5524091`＝规约修订（specs+changes 恰四个文件：specs/slices/006-search-and-trends.md、specs/acceptance.json、specs/contracts/openapi.json、changes/010-search-and-trends-spec.md）。

**结论先行：SLC-006 `verdict: ready`（0 阻断 / 3 非阻断，全部 info）；SLC-001 `verdict: rebind_ready`；SLC-002 `verdict: rebind_ready`。** 第一轮 IR6R-01~07 全部已解决（IR6R-05 为收口时序处置，可接受）；修订未引入新的语义不一致，未触碰共享语义、删除语义、费用与首版范围。

## 摘要与门禁（本机实测）

- 当前 @5524091：SPEC ＝ `e744369815cf663d76435ad601c96645ac2b802fcd9c4c4a8a2f0cb3c6a1bfde`（第一轮 @df94149 为 `424c7ba1…`，变化即本轮四文件修订）；TASKDEF ＝ `21d9cda9bd14228c21f215298ca446ca32b2adbe3c9e7143144c6205a59db0e8`（与第一轮逐字节相同——tasks.json 在增量中零改动）。
- 门禁现状：`check_specs.py` 共 42 行 FAIL，恰为预期两类——SLC-001/002 就绪记录过期（4 条）+ TASK-001~008 运行证据快照过期（38 条），无其他类别（TASK-001~008 依次 6/4/6/6/4/4/4/4 条）。
- 翻 ready 后预期 SPEC ＝ **`bae697a327c12e90dfff05fe0bf0c088137d8f959b62f622d75fe8f133a5749b`**（干跑模拟实测，见下「收口顺序」与 Limitations 的可复现性条件）；TASKDEF 不变。
- 模拟门禁结果：仅翻 ready（slices.json + 切片文件状态句）→ 42 FAIL（SLC-006 自身门禁通过，SLC-001/002 记录过期照旧）；再把 SLC-001/002 记录换绑新摘要（**spec_digest 与 task_definitions_digest 两项都换**）→ 恰 38 FAIL、零其他类别，SLC 三条门禁全过。
- 机械前提直接核验：SLC-006 六个操作全部有本切片用例行使；四个已登记不变量各有 positive+negative（INV-001: AC-601/603·604·606·609·611；INV-004: AC-607/608·612；INV-007: AC-610/613；INV-008: AC-601/604·611）；INV-009 不在切片清单内（见 IR6R-01）。

### 收口顺序（供主代理绑定；顺序错误会自过期）

1. 翻 ready：改 specs/slices.json（SLC-006 status=ready + review 路径）**并**同步 specs/slices/006-search-and-trends.md 第 3 行状态句（两个文件都在 specs/** 内，摘要随之变化）。模拟状态句采用 SLC-002 同款句式（「状态 ready，表示……并通过独立就绪审查（审查记录路径见 specs/slices.json）」）；门禁不解析该句，属惯例同步。绑定必须以**实际翻完后的重算值**为准——`bae697a3…` 仅在编辑逐字节一致时成立。
2. 写 reviews/006-slice-readiness.json 真实记录（reviews/ 不入摘要）：scope 须覆盖 6 个操作与 4 个已登记不变量（check_specs.py:353 只查切片清单内的集合）；建议在记录中说明 INV-009 经 AC-605 行使、由 SLC-002 主有的口径。
3. SLC-001/002 记录换绑：spec_digest＝新值 **且** task_definitions_digest＝`21d9cda9…`。只换前者会残留 2 条「任务定义已变化」FAIL（本轮与第一轮模拟均实测到）。
4. 填 changes/010 §7 占位符（{{SPEC}}/{{TASKDEFS}}）与 §8/§9：changes/** 不在快照清单（snapshot-inputs.json specification=[AGENTS.md, specs/**, tools/**/*.py]），填写不再使绑定失效——IR6R-05 的收口时序处置因此自洽。
5. TASK-001~008 证据重绑（38 条，另行处理）。
终态预期：恰 38 FAIL（全部 TASK-001~008 证据快照过期），SLC 三条门禁 PASS。

## 1. IR6R-01~07 逐项核对

| id | 处置 | 依据（文件:行） |
| --- | --- | --- |
| IR6R-01 | 已解决 | acceptance.json AC-605.invariants＝["INV-009"]；changes/010 §4:40 补句；slice :21 注记「不变量由 SLC-002 主有，本切片以 AC-605 行使」；slices.json SLC-006 不变量清单保持 [001,004,007,008] 未加 INV-009。门禁核对：check_specs.py:314 对用例级 invariants 只查登记存在性；:336-338 的 ready positive+negative 门禁只遍历**切片清单内**的不变量——最小修法恰好不触发「AC-605 是 boundary 单独不够」的问题；INV-009 的 positive+negative 仍由 SLC-002 的 AC-115/116 承担，:169 缺验收映射检查也满足。AC-605 语义确属 INV-009（折叠副本不与主资料混同、includeDuplicates 独立命中） |
| IR6R-02 | 已解决 | slice :27 重写为「写回门槛与候选完全相同（AC-103）：只核验资料在档——任务发起后资料版本即使已前进也照写；同资料同版本同时只有一个未完成任务（SLC-002），不存在同版本新旧任务竞争写回。资料已删除或已清除时整个结果丢弃（任务 failed(document_deleted)）」。逐项核实：候选门槛与 SLC-002 :21／AC-103 完全一致（「发起时的资料版本即使已前进，也只按上述规则补 pending 字段」「资料已删除或已清除则丢弃结果」）；「同资料同版本同时只有一个未完成任务」确为 SLC-002 名下契约 requestRecognition description 所载（「同资料同版本已有 queued/processing 任务时 409 STATE_CONFLICT；已 complete/partial/failed 的可再次发起」），归属准确；`document_deleted` 是 openapi.json:5254-5259 已注册的 failureReason 枚举值，与 AC-121 及实现（services/api/src/db/recognition.ts TaskFailure）一致，非新造状态。候选写 pending／正文整体替换二者门槛相同且机制同构：整体替换的「后写者胜」与 SLC-002「先删除早期任务留下的 pending 观察值再写新候选」一致。丢弃分支有 AC：删除／清除后排队任务写回不复活由 AC-613 行使，软删除路径另由 AC-121 行使。版本前进不改资料关联原件（updateDocument 只动四字段、原件不可变、confirmDuplicate 折叠不挂文件），正文页引用不会脱离「该资料自己关联的原件 × 页段」片段双重约束。无残留两读 |
| IR6R-03 | 已解决 | 三处文本一致：slice :35、openapi getIndicatorResults.description、IndicatorResults.truncated.description 均写明「起始日最新者优先、起始日相同观察值 id 较大者优先、未知日期最先被截去，返回子集仍按原排序给出」——确定的全序，无两读（排序展示为 id 升序与截断取舍 id 较大优先是两件事，各自确定、互不矛盾）。AC-615 given 增「第三个分组有 1200 条起始日互不相同的日精度结果」，then 钉住「被截去的最早 200 条不在返回中」——可观察、可证伪（1200−1000＝200 算术自洽）。两个取舍子分支仍无用例使其成为决定性分支 → 新发现 IR6R2-01（info） |
| IR6R-04 | 已解决 | AC-609 补「随后妈妈取消关注并再次重放同一幂等键」→「取消后重放为 404、不重建，关注列表不变」，与 slice :41、followIndicator description（「若该关注项此后已被取消，重放返回 404，不重建」）三方一致；AC-612 补「查询不存在的分组」→ 404「与该患者没有已确认结果时同一结构」，与契约 getIndicatorResults 404 锚（「与无资格同一结构」）链成同一 404 族，单读；AC-611 补「再对自己的患者使用另一账号签发的 listIndicators 游标」→「他人游标 422，与游标无效同一结构」，与 components.parameters.IndicatorCursor description（「任一不符或游标无效/过期 422」）一致。另：slice :33 listIndicators 句尾新增「不符或无效 422」（处置清单未申报，修订本身核对无误）→ 新发现 IR6R2-02（info） |
| IR6R-05 | 处置可接受 | changes/010 §7 占位符在 @HEAD 仍为 {{SPEC}}/{{TASKDEFS}}（§8/§9 同为待填）——与「翻 ready 之后的最终摘要」的收口时序一致，提前填反而必错。changes/** 不在规约摘要清单内，收口填 §7/§8/§9 不使绑定失效（见上文收口顺序第 4 步）。处置成立，前提是收口提交确实包含该填写 |
| IR6R-06 | 已解决 | slice :41 补「同键重放（先验证当前资格，INV-008）返回首次结果」，与根 x-idempotency.authorizationBeforeReplay=true、SLC-002 :27 同款句一致；单读。残留：资格撤销后的同键重放仍无用例行使 → 新发现 IR6R2-03（info） |
| IR6R-07 | 已解决 | (a) AC-603.operations 收窄为 ["listDocuments"]，与 when/then 行使路径（他家庭患者 ID/游标，均 listDocuments）一致；(b) slice :35 补「每条另含 followedByCaller 与 followId，口径同 listIndicators（只反映调用账号）」，openapi description 同步补「followedByCaller/followId 只反映调用账号自己的关注」，两处一致；(c) AC-616→[RQ-001,RQ-007]、AC-619→[RQ-001,RQ-008]，AC-617/618/620 本就未标 RQ-014，AC-405 仍标 [RQ-001,RQ-014]——五个 Android 用例口径统一；RQ-014 仍有 AC-405 承接、RQ-001 有 AC-616~620，每个映射需求 ≥1 用例保持 |

## 2. 修订对抗检查（增量 df94149..5524091）

- **diff 范围**：specs+changes 恰四文件；全树另含 bf818d0 的 reviews/006-slice-readiness.md 与 evidence 日志（非规约文件）。SLC-001/002 切片文件、decisions.json、domain.md、requirements.json、tasks.json 零改动（git diff 输出 0 行）。
- **openapi.json**：恰 2 个 hunk——getIndicatorResults.description 与 IndicatorResults.truncated.description，两者都是 df94149 新增的 SLC-006 自有内容；listDocuments 与 20 个既有操作在本增量逐字节未动（叠加第一轮对 7e7c8b2..df94149 的核验，既有操作自基线以来仅 listDocuments 纯追加，其余逐字节未变）。examples 未动（示例校验无新 FAIL）。
- **acceptance.json**：恰 8 个 hunk——AC-603/605/609/611/612/615/616/619，全部 SLC-006 用例；AC-103/104/106/121 与 SLC-001/002 全部用例原文未动；无用例增删（仍 21 条新用例），TASK-009~012 的 cases 映射因此不失效。
- **tasks.json 覆盖实测**：TASK-009＝601~606+613/614/104（9）、TASK-010＝607~612+615/106（8）、TASK-011＝616~620（5）、TASK-012＝405（1），合计 23＝AC-601~620＋AC-104/106＋AC-405，不重不漏。注：AC-404 属 TASK-008（SLC-002 设备验收），本就不在 TASK-009~012 名下——任务书「AC-404/405」处与登记簿不符系任务书笔误，登记簿本身正确且未变。
- **文字两读排查**：五处切片修订段落、两处契约描述、八条用例修订逐一单读核验（见上表依据列）。无新引入的两读。
- **共享/删除/费用/首版范围**：修订全部落在 SLC-006 自有文本。共享语义不变（资料与观察值仍家庭共同可见）；删除语义不变——rule (a)/(b) 的删除/清除丢弃与 SLC-002/AC-121/AC-613 既有口径一致，「版本已前进也照写」是对 SLC-002 已接受语义（AC-103）的对齐，不是新行为；无费用与首版范围变化。规约修订无需新的用户授权。

## 3. SLC-001 / SLC-002 重绑复核（维持 rebind_ready）

增量未触及两切片的任何语义承载文件：001/002 切片文件 0 diff；acceptance.json 的 8 个 hunk 全在 AC-60x；openapi.json 的 2 个 hunk 全在 SLC-006 自有操作/Schema；listDocuments 在本增量逐字节未变；TASKDEF 摘要逐字节不变；AC-605 标注 INV-009 只是从 SLC-006 侧行使既有不变量，不改变 SLC-002 的 AC-115/116 与行为条款。**结论：SLC-001 `rebind_ready`、SLC-002 `rebind_ready` 维持**，换绑按上文收口顺序第 3 步执行（两个摘要字段都换）。

## 4. 安全与隐私复核

修订没有新增数据出口或放宽任何约束：截断取舍、游标 422、不存在分组 404、取消后重放 404 均为收紧或澄清；AC-605 标注 INV-009 不改变行为；正文写回口径与 SLC-002 对齐后，删除/清除丢弃路径（任务 failed(document_deleted)、不复活可搜内容）由 AC-121/AC-613 双重行使。复核无回归：跨家庭 404/422 同构（AC-603/611）、关注项账号私有（AC-609/610，他人 followId 404 不区分存在性）、幂等键账号作用域（根 x-idempotency.scope 含 authenticatedAccountId、authorizationBeforeReplay=true）、被移除账号关注项不可达（slice :51）均保持。

## 5. 新发现

- **IR6R2-01**　blocking：否　severity：info　涉及：specs/slices/006-search-and-trends.md:35、specs/contracts/openapi.json（getIndicatorResults.description、IndicatorResults.truncated）、specs/acceptance.json AC-615。
  问题：截断取舍的两个子分支——同起始日「id 较大者优先」与「未知日期最先截去」——在三处文本钉住且 AC-615 的 then 复述，但没有任何用例的夹具使它们成为决定性分支（1200 条组起始日互不相同；同日组只有 2 条且远离 1000 边界）。按 AGENTS 规则 5「测试期望来自验收场景」，纯按 AC 编写的集成测试不会必然覆盖这两个分支。
  建议：TASK-010 编写集成用例时在 AC-615 名下补一条边界夹具（如第 1000/1001 条同起始日，或 >1000 条中含未知日期），或在 changes/010 §8 遗留问题登记。
- **IR6R2-02**　blocking：否　severity：info　涉及：specs/slices/006-search-and-trends.md:33。
  问题：处置声明不完整——listIndicators 句尾「游标绑定账号、家庭、患者与页大小，不符或无效 422」为本次修订新增，但主代理的处置清单未申报。修订本身核对无误（与 components.parameters.IndicatorCursor description「任一不符或游标无效/过期 422」及 AC-611 逐字一致，且恰好补上第一轮 IR6R-04(c) 指出的切片侧缺口），无行为影响。
  建议：收口填 changes/010 §8 时把该句补进处置记录，保持「申报＝diff」的审计惯例。
- **IR6R2-03**　blocking：否　severity：info　涉及：specs/slices/006-search-and-trends.md:41、specs/acceptance.json AC-609/611。
  问题：followIndicator「资格撤销后同键重放 → 404（先验证当前资格，INV-008）」有定义（slice :41、根 x-idempotency.authorizationBeforeReplay）但无用例行使——AC-609 行使的是资格有效时重放与取消后重放，AC-611 行使的是撤销后的全新操作。IR6R-06 建议的「与重放 404 用例一并落 AC」只落了一半。
  建议：与 IR6R2-01 一并在 TASK-010 集成用例补齐（撤销资格后重放幂等键断言 404），或在 §8 遗留问题登记。

## 6. 范围与授权复核

SLC-006 需求映射 RQ-001/002/007/008/014 全部 user_confirmed（requirements.json 逐条核对）；INV-009 为 adopted_constraint、映射 RQ-004/008，AC-605 行使合规。修订批次未触碰共享语义、删除语义、费用与首版范围（§2 逐项核验）；规约修订（specified 切片内的行为澄清与对齐）属工程层可逆决定，无需新用户授权。DEC-026/027 引文链条沿用第一轮核对结论（本轮无新引文）。

## 7. Limitations

- 只读审查：未运行集成/设备/契约测试（本批零代码改动）；未重建 contract.generated.json；未跑 tools 自测。规约检查器不判定语义真实性，本报告结论建立在上述人工交叉核对之上。
- 会话记录本审查不可访问（同第一轮）：DEC-026 用户引文链条沿用第一轮「变更记录 §2 与 DEC-026 互证一致」的核对结论，本轮无新增引文。
- 干跑模拟在 /tmp 一次性副本（/tmp/slc006-flip-sim）上完成，已删除。模拟中的就绪记录为占位内容，非正式记录。**摘要可复现性条件**：`bae697a3…` 仅当主代理的翻 ready 编辑与模拟编辑集逐字节一致时成立——模拟编辑为 (i) slices.json 经 json.dumps(indent=2, ensure_ascii=False)+末尾换行往返（已验证与仓库现有序列化逐字节保真）改 SLC-006 status 并在对象末尾（path 之后，同 SLC-002 惯例）加 review 键，(ii) 切片文件第 3 行状态句替换为 SLC-002 同款 ready 句式。任何措辞或键位差异都会改变摘要——**绑定必须以实际翻完后重算的值为准**，本值用于预期核对而非直接抄写。
- 未复核 SLC-005 状态与 AC-405 归属之外的其他切片登记（不在本轮范围；门禁全过）。
- 规约摘要覆盖 AGENTS.md + specs/** + tools/**/*.py（除 tasks.json 运行态）；本报告与日志不入摘要。

## Findings 汇总

| id | severity | blocking | 一句话描述 |
| --- | --- | --- | --- |
| IR6R2-01 | info | 否 | 截断取舍两子分支（同日 id 优先、未知日期先截）三处钉住但无用例使其成为决定性分支 |
| IR6R2-02 | info | 否 | slice :33 listIndicators 游标 422 句为未申报修订（本身核对无误），处置记录应补申报 |
| IR6R2-03 | info | 否 | 资格撤销后的同键重放 404 有定义无用例（IR6R-06 的 AC 建议只落一半） |

IR6R-01~07 处置核对：七项全部已解决（IR6R-05 为收口时序处置，可接受）；无处置不当。

命令与关键输出见 [evidence/slc-readiness-review-chg010-round2.log](../evidence/slc-readiness-review-chg010-round2.log)。
