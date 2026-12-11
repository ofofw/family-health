# CHG-010 切片就绪独立审查（SLC-006 首审 + SLC-001/SLC-002 重绑复核）

- 审查角色：独立审查员（本报告），独立于实现代理（主代理）。只读审查；仓库受跟踪文件零改动，仅新建本报告与 `evidence/slc-readiness-review-chg010.log`，不提交、不推送、未启动子代理。
- 所审 HEAD：`df94149`（main；工作区受跟踪文件无改动。上一已审规约基线 `f5766001…` ＝ 提交 `7e7c8b2`；其后仅 `d140f5b` 草案（纯新增 changes/proposals/010）与 `df94149` 规约批次）。

**结论先行：SLC-006 `verdict: ready`（0 阻断 / 7 非阻断：medium 1、low 4、info 2）；SLC-001 `verdict: rebind_ready`；SLC-002 `verdict: rebind_ready`（重绑触发因子核实为且仅为新增 TASK-009~012）。** 查档搜索、指标趋势与各自关注的范围、行为、失败语义、契约与验收已写全并互相一致；安全与隐私路径（家庭隔离、片段来源限制、关注账号私有性、幂等重放、游标绑定、删除传播）逐项核对无泄露通道。发现均不构成语义阻断，可在收口批次顺手处理。

## 三项摘要（本机实测，`tools/check_specs.py`）

- SPEC（当前 @df94149）＝ `424c7ba1202037d3e241d6c693a7fbaf472d97dab417005c361298e74c9c4b0e`（旧 `f5766001…`）
- TASKDEF ＝ `21d9cda9bd14228c21f215298ca446ca32b2adbe3c9e7143144c6205a59db0e8`（旧 `9ef68f11…`；变化仅为新增 TASK-009~012，TASK-001~008 定义八字段逐项零变化）
- 注意：SLC-006 翻 `ready` 需改 specs/slices.json（status + review 字段），规约摘要将再变为 **`2dc4bc057d49…`**（干跑模拟实测，见要点 6）。收口时须先落规约修订、再翻 ready、最后绑定摘要，全部记录绑最终值。
- 门禁现状：`check_specs.py` 共 42 行 FAIL，恰为预期两类——SLC-001/002 就绪记录过期（4 条）+ TASK-001~008 运行证据快照过期（38 条），无其他类别。

## 1. 内部一致性

切片文件、OpenAPI（参数、Schema、示例、错误码、x-requirements/x-invariants）、验收场景、任务登记、决定记录交叉核对总体一致：26 个操作与「21+5」相符；契约 0.2.1→0.3.0、tags/x-slices 追加 SLC-006、x-idempotency 逐字节未变；listDocuments 描述句级 diff 仅新增 7 句搜索细则（零删除/零改写），x-invariants 追加 INV-008、x-requirements 追加 RQ-007，与 changes/010 §3/§4 逐项相符；acceptance.json 纯新增 21 用例（AC-601~620、AC-405），AC-104/106 原文未动且原本就属 SLC-006；TASK-009~012 的 cases 划分（601~606+613/614/104 | 607~612+615/106 | 616~620 | 405）恰好无重叠无遗漏地覆盖全部新用例；切片、slices.json、tasks.json、acceptance.json 的需求映射（RQ-001/002/007/008/014）相互一致；JSON 全部为规范序列化；domain.md、README.md、proposals 同步与 changes/010 §4 相符；changes/010 十节齐备且与 templates/change.md 逐节对应。两处不一致见 IR6R-01、IR6R-05、IR6R-07。

- **IR6R-01**　blocking：否　severity：low　涉及：specs/slices/006-search-and-trends.md:21（§重复资料标题）、specs/slices.json（SLC-006.invariants=[001,004,007,008]）、changes/010-search-and-trends-spec.md §4、specs/acceptance.json AC-605（invariants=[]，kind=boundary）。
  问题：切片文件把重复资料折叠规则冠以「（INV-009）」，但 slices.json 的 SLC-006 不变量清单与 changes/010 §4 均未列 INV-009；真正行使该规则的 AC-605 也未标 INV-009。三处登记口径漂移，就绪记录的 scope 认证与实现者读到的「本切片不变量」可能不同。
  建议：最小修法是在 AC-605 的 invariants 加 `INV-009` 并在 changes/010 §4 补一句（INV-009 仍由 ready 的 SLC-002 主有，listDocuments x-invariants 已含）；注意门禁机制——若把 INV-009 加入 slices.json 的 SLC-006 行，则 ready 时要求存在引用它的 positive+negative 用例（AC-605 是 boundary，单独不够），须同时补一条 negative 或沿用 SLC-002 的 AC-115/116 口径并在审查记录 scope 中说明。

- **IR6R-05**　blocking：否　severity：low　涉及：changes/010-search-and-trends-spec.md §7（`{{SPEC}}`、`{{TASKDEFS}}` 占位符）。
  问题：变更记录 §7 留有未填的摘要占位符，与上轮 IR8R-01（CHG-009 占位符残留）同类缺陷再现；当前实际值为 424c7ba1… / 21d9cda9…，但收口翻 ready 后应为 2dc4bc05…（见要点 6）。
  建议：收口提交把 §7 占位符填为最终摘要（翻 ready 之后的值），避免又一次「落批→勘误→再换绑」。

- **IR6R-07**　blocking：否　severity：info　涉及：specs/acceptance.json AC-603/AC-616~620、specs/slices/006-search-and-trends.md:35、specs/contracts/openapi.json IndicatorResults。
  问题（三处轻微、互不影响行为）：(a) AC-603 的 operations 列出 listIndicators/getIndicatorResults/listFollows，但 given/when/then 只行使 listDocuments 路径（他家庭患者/游标）；指标侧的同类反例另由 AC-611 覆盖，operations 字段夸大了本用例范围。(b) IndicatorResults 响应含 followedByCaller/followId，切片 §指标分组与趋势的 getIndicatorResults 段未提及（只写在 listIndicators 段），属契约超集而非矛盾。(c) AC-616/619 标 RQ-014 而 AC-617/618/620 未标——同批五个 Android 用例引用口径不一（既有惯例是功能用例不标、设备用例标）。
  建议：(a) 把 AC-603 operations 收窄为 listDocuments（或把 when 扩为对四个操作逐一施加）；(b) 切片下次触碰时补一句；(c) 五个用例统一口径。

## 2. 完整性

失败语义（401/404/409/422/503、幂等三态、游标绑定、q 限长与去空白、日期精度展开、%/_ 字面、默认折叠副本、50 项上限、name≤120/unit 非空、空串 unit 422、回收站/清除/改归属传播、识别正文写回核验）在切片与契约均已定义且相互一致；日期精度筛选的三组期望（AC-602）与展开规则算术自洽。残余含糊与缺口如下。

- **IR6R-02**　blocking：否　severity：medium　涉及：specs/slices/006-search-and-trends.md:27（识别正文规则 (a)「任务仍是该资料当前版本的任务」）、对照 specs/slices/002-intake-recognition-review.md:21 与 AC-103。
  问题：措辞两读——(i)「该任务仍是该资料最新一次发起、未被取代的识别请求」；(ii)「该任务属于资料的当前版本」。而 SLC-002/AC-103 明文「发起时的资料版本即使已前进，也只按上述规则补 pending 字段」——旧任务完成仍写候选。同一晚到任务：候选按 (ii 不成立) 照写，正文按任何一读都可能被判「核验不过」而丢弃或整体替换旧正文。两个实现者对「被新请求取代的旧任务写回时，正文是否替换」会做出相反选择（观察上表现为搜索片段差异）。回收站/已删除路径已由 AC-613 钉住，唯独「被取代任务」路径两可。
  建议：把 (a) 改写为无歧义表述（如「任务仍是该资料最新一次发起、未被更新的识别请求取代；资料已删除或已清除时丢弃」），并明说正文整体替换是否沿用 AC-103 的「版本已前进仍写」口径。
- **IR6R-03**　blocking：否　severity：low　涉及：specs/slices/006-search-and-trends.md:35 与 specs/contracts/openapi.json IndicatorResults.truncated、AC-615。
  问题：「超过 1000 条时只返回最近 1000 条」未定义保留哪一端——响应按 observedOn 起始日升序排列，「最近」直觉是保留尾部（起始日最新），但未写明；未知日期排在升序末尾，截断时先截谁；起始日相同的并列条目截断时按 id 保留哪半。两个实现者可以给出不同的 1000 条子集（最旧的 1000 条也是合法读法），AC-615 只断言「给最近 1000 条并标明被截断」，不钉住具体子集，不可证伪。
  建议：写明「按响应排序保留最后 1000 条（即起始日最新者；起始日相同按 id 升序保留 id 最小者），未知日期条目最先被截去」或等价规则，并在 AC-615 的 then 里落到可观察子集。
- **IR6R-04**　blocking：否　severity：low　涉及：specs/acceptance.json AC-609/AC-612、specs/slices/006-search-and-trends.md:35/41、specs/contracts/openapi.json followIndicator/getIndicatorResults/IndicatorCursor。
  问题：三条已定义的失败语义没有任何 AC 行使，集成测试按 AGENTS.md 规则 5「期望来自验收场景」将不会覆盖：(a) followIndicator 同键重放但关注项此后已被取消 → 404 不重建（防复活的关键路径，切片 :41 与契约 description 均已定义；AC-609 只钉住「仍关注时重放返回首次结果」）；(b) getIndicatorResults 对不存在的分组 → 404（AC-612 只钉住空串 unit 422；「关注不存在的分组 422」有、查询 404 无）；(c) listIndicators 的游标绑定不符 → 422（IndicatorCursor 参数 description 已定义，切片 :19 只写 listDocuments 的游标 422）。
  建议：在 AC-609 的 when 补「取消后重放同一幂等键 → 404 且列表不变」、AC-612 补「查询不存在的分组 → 404」；listIndicators 游标 422 可由契约测试覆盖并在 TASK-010 的集成用例中落一条断言。

## 3. 安全与隐私

逐通道对抗核对，未发现泄露通道：搜索五类来源全部是家庭共同可见数据，正文片段被双重约束为「该资料自己关联的原件 × SourceFileRef 页段」（切片 :15、SearchMatch description、AC-601 三处一致），共享文件的其他页不可入片段；识别正文没有任何原样返回的 HTTP 出口（非目标明文排除全文浏览界面），只以片段出现；跨家庭由 AC-603（同关键词不同家庭、他家庭患者 ID/游标）与 AC-611（指标与关注）行使，404/422 与对象不存在同构；游标签发账号绑定（他人游标 422）；关注项按（账号、患者、name、unit）私有——listFollows/unfollow 只触自己的、他人 followId 一律 404 不区分存在性、listIndicators/getIndicatorResults 的 followedByCaller/followId 只反映调用账号；幂等键作用域含 authenticatedAccountId 且 authorizationBeforeReplay=true，他账号同键取不到响应；被移除账号的关注项保留但不可达且只存键不存读数（切片 :51 明文）。唯一残余措辞问题：

- **IR6R-06**　blocking：否　severity：info　涉及：specs/slices/006-search-and-trends.md:41（「同键重放返回首次结果」）。
  问题：该句没带全站重放规则的「先验证当前资格」限定（INV-008、契约 x-idempotency.authorizationBeforeReplay=true、SLC-002 :27 的同款句子都有限定）。单独读切片 006 的实现者可能实现「先查幂等记录、命中即回放」的顺序，撤销资格后重放 followIndicator 会回放 201 而不是 404。AC-611 只行使了资格撤销后的全新操作，没行使重放。
  建议：句子补「（先验证当前资格，INV-008）」；与 IR6R-04(a) 的重放 404 用例一并落 AC。

## 4. 范围与授权

SLC-006 需求映射 RQ-001/002/007/008/014 全部为 user_confirmed（requirements.json 逐条核对），无 derived 冒充；RQ-003/004 的移除合理——AC-104/106 不行使它们，档案独立与批量收纳已由 SLC-001/002 交付并验收，保留会是无证据映射，而新增的 RQ-001/014 恰有 AC-616~620/AC-405 承接（每个映射需求至少一条用例，已核）。DEC-026（user）/DEC-027（engineering）归类恰当：关注归属是主代理明示「需要你定」的产品选择，其余六组选择（匹配规则、日期口径、正文派生、分组口径、关注键、不翻页）均为契约内可逆展示/存储选择，且逐条落在 DEC-009/014/017/018 的既有范围（已核对四条决定原文）；DEC-027 的引用无越权。共享语义不变（资料与观察值仍家庭共同可见），账号私有关注项的新数据类别有 DEC-026 的用户授权；删除语义不变（取消关注不删资料；正文随清除清除，与 DEC-017 的清除口径一致）；无费用与首版范围变化（不引搜索引擎/向量库；SLC-006 在 DEC-019 清单内）。用户决定原话核对：DEC-026 与 changes/010 §2 的提问文本在去除 markdown 粗体/空白后逐字一致，两处「1」与三个时间戳（UTC+8）一致——但会话记录本身本审查不可访问，见 Limitations。

## 5. 可验收性

AC-601~620 的 given/when/then 均含可观察结果（响应字段、片段内容、状态码与结构、界面行为），可由集成测试（AC-601~615）与设备用例（AC-616~620、AC-405）证实；AC-405 沿用 DEC-023/024 的模拟器口径（fh-api29、normal、来源四项标注、不冒充 AC-401），与 AC-403/404 文式一致。SLC-006 登记的四个不变量每个都有 positive+negative 用例（INV-001: AC-601/603·604·606·609·611；INV-004: AC-607/608；INV-007: AC-610/613·614；INV-008: AC-601/604·611），六个操作各有 ≥1 条本切片用例——ready 门禁的机械条件全部满足（干跑模拟实证，见下）。缺口是三条已定义失败语义无 AC（IR6R-04）与 truncation 断言不可证伪（IR6R-03），均为补强而非语义阻断。

## 6. SLC-001 / SLC-002 重绑复核

对照 `git diff 7e7c8b2..df94149 -- specs/`（并对照 d140f5b 草案拆分）逐项核实：

- **SLC-001 切片文件**：零改动。**SLC-002 切片文件**：仅 +2 行指路句（「listDocuments 的默认行为……由本切片定义；关键词与日期搜索……由 SLC-006 细化……只在带搜索条件时生效，不带搜索条件时行为不变」），是 changes/010 §4 明文申报的澄清句，不动任何行为条款。
- **OpenAPI**：21 个既有操作中 20 个逐字节未变；唯一改动的 listDocuments 是描述纯追加（7 句搜索细则，句级 diff 零删除零改写）+ 三个新增可选参数 + DocumentSummary 追加可选 match（required 列表未动）+ tags/x-requirements/x-invariants 追加；全部共享 Schema（除 DocumentSummary 加性扩展）、参数、响应、x-idempotency 零变化。不带搜索条件的行为条款原文未动，且新增文本自身声明「排序与游标规则不变」。
- **acceptance.json**：0 条既有用例被修改或删除（diff 删除行仅文件头），新增 21 条全属 SLC-005/006。
- **tasks.json**：TASK-001~008 八个定义字段逐项零变化；taskdef 摘要变化唯一成因是新增 TASK-009~012。
- **decisions.json / domain.md**：纯追加（DEC-026/027 两段；domain 两段新概念 + 一句把「识别正文」并入既有 INV-001/008 管辖列举），无既有条款改写。

**结论：SLC-001 `rebind_ready`；SLC-002 `rebind_ready`。** 两份就绪记录按既有 history 惯例换绑当前摘要即可，无任何行为条款需要重审。操作顺序提示（非缺陷）：先落本报告的规约修订（如采纳）、再翻 SLC-006 ready 并写 reviews/006-slice-readiness.json、最后统一绑定最终摘要——干跑模拟实证：翻转后摘要为 `2dc4bc057d49…`，三份就绪记录绑该值后门禁只剩 TASK-001~008 的 38 条预期快照过期，SLC 三条门禁全过（第一次模拟先绑后翻导致记录自过期，系模拟顺序工件，已重做并删除副本）。

## 用户决定原话的核对

方法与结果：以文本比对核对 DEC-026 引文与 changes/010 §2 引文——提问原文（含两个选项全文）、用户两次回复「1」、三个时间戳（2026-12-10 14:10:30 / 22:45:40，2026-12-11 10:06:20，UTC+8）全部一致；proposals/010 的「待确认的产品选择」段已按 DEC-026 改为删除线加确认注记，无残留旧读法。**限制**：本审查按任务书无会话记录访问权限，无法对会话原文逐字复核（上轮 CHG-009 审查曾用 t3_thread_read 直读会话，本轮不可用）；引文链条的起点（会话→变更记录）只能采信「第 2 节原话系逐字存档」的声称与 DEC-026/变更记录两处互证的一致性。

## Limitations

- 只读审查：未修改任何受跟踪文件，未运行集成/设备/契约测试（本批零代码改动）；未重建 contract.generated.json（TASK-009 范围）；未跑 tools 自测（unittest，其中 baseline 用例绑旧摘要、预期失败，与本审查无关）。
- 未逐字复核会话记录（见上）；未验证识别正文在真实 OCR 供应商下的覆盖率（规约明文归 TASK-009 之后的验证）。
- 干跑模拟在 /tmp 一次性副本上做，仅验证门禁机械条件与重绑顺序，副本已删除；模拟中的就绪记录占位内容非正式记录。
- 规约摘要按 snapshot-inputs.json 覆盖 AGENTS.md + specs/** + tools/**/*.py（除 tasks.json 运行态）；本报告与日志不入摘要。

## Findings 汇总

| id | severity | blocking | 一句话描述 |
| --- | --- | --- | --- |
| IR6R-01 | low | 否 | 切片文件冠 INV-009 的重复折叠规则在 slices.json/changes §4/AC-605 三处登记均未标注，口径漂移 |
| IR6R-02 | medium | 否 | 「任务仍是该资料当前版本的任务」两读，晚到被取代任务的正文替换与 SLC-002/AC-103 候选规则可能被实现为相反行为 |
| IR6R-03 | low | 否 | IndicatorResults 截断「最近 1000 条」未定义保留端与未知日期/同日并列取舍，AC-615 不可证伪 |
| IR6R-04 | low | 否 | 三条已定义失败语义无 AC：重放遇已取消关注 404、不存在的分组查询 404、listIndicators 游标不符 422 |
| IR6R-05 | low | 否 | changes/010 §7 {{SPEC}}/{{TASKDEFS}} 占位符未填（IR8R-01 同类再现），收口须填翻转后的最终摘要 |
| IR6R-06 | info | 否 | 切片重放句缺「先验证当前资格（INV-008）」限定，单读可能实现撤销资格后重放仍回放 201 |
| IR6R-07 | info | 否 | 三处轻微口径不一：AC-603 operations 超出场景、IndicatorResults 响应字段切片未提、AC-616~620 的 RQ-014 引用不统一 |

命令与关键输出见 [evidence/slc-readiness-review-chg010.log](../evidence/slc-readiness-review-chg010.log)。
