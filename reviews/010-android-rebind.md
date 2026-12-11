# CHG-010 重绑复核：Android 与设备侧五任务（TASK-002/005/006/007/008）增量独立审查

- 所审提交：**ddb3e59**（主仓 master HEAD；审查开始时工作区干净）
- 开始：2026-12-11T12:09:16+0800；结束：2026-12-11T12:21:10+0800
- 审查员：独立审查子代理（claude-sonnet-5-5），独立于实现代理
- 操作日志：evidence/task-0025678-rebind-chg010.log（命令与关键输出）
- 范围声明：TASK-001/003/004 与三份切片就绪记录不在本报告范围（另有审查员）。未重建或重跑任何 Android / 设备测试——代码未变，重跑不在本次范围（见局限）。

## 结论先行

- TASK-002 `verdict: ready`
- TASK-005 `verdict: ready`
- TASK-006 `verdict: ready`
- TASK-007 `verdict: ready`
- TASK-008 `verdict: ready`
- 阻断项数：**0**；非阻断项数：**3**（IR10A-01/02/03，均 info）

判定依据（对五个任务共同成立）：ddb3e59 对五份运行记录只换 spec_digest（f5766001…→650cdfa1…，实算核对一致）并追加 CHG-010 溯源句；code_digest 经一次性克隆实算仍为 6fa53977…，与全部十份绑定记录一致；CHG-010 的规约变化对这五个任务纯属外围——11 个相关 AC 原文未动、TASK-001~008 定义字段未动、DEC-023~025 未动、契约既有操作中仅 listDocuments 追加式变化（可选 q/dateFrom/dateTo 与可选 match），不在五份记录 cases 声明范围内；门禁中五份运行记录零 FAIL，剩余 FAIL 全部来自八份绑旧摘要的旧审查记录（本批之后的增量审查换绑即消除）。未发现需要重审的行为或证据问题。

## 逐项核实

### 1. 代码摘要与零改动 —— 通过

做法：一次性克隆 /tmp/fh-review-chg010-b 检出 ddb3e59，逐任务实算 `--code-digest`；用 git diff 核对 allowed_paths（五任务均为 `apps/android/`、`tests/android/`）自上次审查以来零改动。

观察：
- 实算值：TASK-002/005/006/007/008 全部 = `6fa53977b57fdba422c47c4238bf824abdedf0689bf42f10f325275e31f3f270`，与五份运行记录、五份旧审查记录记载的 code_digest 逐一相等。
- 基准提交：TASK-002/005/006 取各审查记录（task-002-review-10.json、task-005-review-chg009.json、task-006-review-2.json）environment 字段「所审提交 30ccd96」；TASK-007/008 取 task-007-review.json / task-008-review.json environment 字段「本地检出 e7b5668」。两者均为 ddb3e59 的祖先。运行记录 JSON 本身不含提交号字段，三份集成记录 note 另写明构建服务器代码 HEAD 3d25be0，一并纳入核对。
- e7b5668..ddb3e59 在 allowed_paths 内：**零改动**（TASK-007/008 严格成立）。
- 30ccd96..ddb3e59 在 allowed_paths 内：有且仅有 `M tests/android/README.md`，且该改动发生在 e7b5668 本身（CHG-009 Android 独立审查收口），内容为「真机执行时」→「设备执行时（真机或模拟器）」的措辞修正——正是 review-10 台账 IR10A-02「设备执行范围的措辞」处置句「README 已澄清」所指的修改。`.md` 在 snapshot-inputs.json 的 exclude_suffixes 中，不进代码摘要；3d25be0..ddb3e59 同样只有这一个文件。故「代码与测试零改动（代码摘要仍 6fa53977…）」在摘要意义上成立（见 IR10A-03 的措辞精度说明）。

结论：五份记录的 code_digest 绑定在 ddb3e59 上仍然成立；重绑所依赖的「代码零改动」前提成立。

### 2. 规约变化是否触碰五个任务的口径 —— 未触碰

做法：以 7e7c8b2 为基准（规约摘要旧值来源），对 specs/ 逐文件做对象级对比，并读 changes/010-search-and-trends-spec.md 全文对照申报范围。

观察：
- acceptance.json：AC-003/004/005（TASK-002）、AC-107/114/119（TASK-005）、AC-102/110/120（TASK-006）、AC-403/404（TASK-007/008）共 11 条逐对象比对**全部原文未动**；新增恰为 AC-405 与 AC-601~620，无既有 AC 被改或删除。
- tasks.json：TASK-001~008 的定义字段（title/slice/requirements/cases/allowed_paths/required_evidence/depends_on/blocking_decisions）全部未动；变化仅限运行态 status/evidence/note 与新增 TASK-009~012（状态均 planned、无 evidence、未借用证据）。
- decisions.json：DEC-023/024/025（设备验收环境、模式、大字号口径）原文未动；新增仅 DEC-026（用户）/DEC-027（工程）。
- openapi.json：版本 0.2.1→0.3.0，操作 21→26（新增 5 个 indicators/follows 操作，无删除）；既有操作中仅 listDocuments（GET /families/{familyId}/documents）变化，且为追加式：新增可选参数 q/dateFrom/dateTo（均 required:false）、DocumentSummary 新增可选 match（描述「无关键词时省略」）、tags/x-requirements/x-invariants 元数据扩展（+SLC-006/RQ-007/INV-008）、description 旧文前缀追加、examples 剥离新增 search 变体后逐字节一致；components 仅新增 schema/parameter，无既有修改。
- slices.json：SLC-005 仅 cases 追加 AC-405；SLC-002 仅切片文件加一句指向（默认行为不变）；SLC-001~004 行未动；SLC-006 outline→ready。domain.md 新增两段 SLC-006 说明并将「搜索索引」句扩展为「搜索索引与识别正文」，不涉设备验收口径。
- SLC-006 与 TASK-009~012 的声明（cases AC-601~620、AC-405）与五任务的 cases（AC-003/004/005/102/107/110/114/119/120/403/404）不相交；TASK-009~012 未改变五任务任何声明。

结论：CHG-010 的规约变化没有改动这五个任务依赖的任何口径；五份记录的 cases 声明范围不受影响，溯源句中「不在本记录 cases 声明范围内」的说法与事实相符。

### 3. 记录与文档的事实核对 —— 相符

做法：读 ddb3e59 的 diff 与五份运行记录、specs/tasks.json、evidence/README.md 现值，逐句核对提交号、摘要前缀、数字、文件名。

观察：
- 五份运行记录：diff 显示除 spec_digest（f5766001…→650cdfa1…，全值与实算一致）与 note 外无任何字段变化；绑定日志、timestamp（002/005/006=2026-12-06T20:23:25+08:00，007/008=2026-12-09T08:06:30.488Z）、supporting_logs 清单未变且全部文件存在、exit_code=0——与「未重跑」声明一致。溯源句中 2026-12-11、6fa53977…、listDocuments 追加可选 q/dateFrom/dateTo 与 match、DEC-023~025 未动，逐项属实。形态差异：TASK-002/005/006 是在既有 note 末尾追加；TASK-007/008 此前无 note 字段，本次为**新增** note 字段且句首带一个空格（见 IR10A-02）。
- specs/tasks.json：五任务 note 各追加一句 CHG-010 收口句，其中记录号（review-10 / review-chg009 / review-2 / review / review）、「绑旧摘要」「新一轮（增量）独立审查待出」与八份旧审查记录的实际状态（均绑 f5766001…、verdict ready、无 open 阻断项）一致；TASK-007/008 note 另有「AC-403/404 口径未动」，与 decisions/acceptance 对比结果一致。
- evidence/README.md 末尾 CHG-010 段：650cdfa1…/21d9cda9… 经实算核对；「十一份运行证据」= TASK-001/003/004 六份 + TASK-002/005/006 三份 + TASK-007/008 两份，计数正确；「八份独立审查记录仍绑 f5766001…」逐一核实成立；中间值 424c7ba1…/e7443698…/bae697a3… 仅出现在三份就绪记录 history 条目的 spec_digest 字段（另见 67d10e42…），现绑 spec 650cdfa1…/task_definitions 21d9cda9…、verdict ready。服务端段落（2abb344 重跑、契约 4/4、集成 43/43 = 15+12+16）的事实核对不在本报告范围。
- specs/tasks.json 中五任务 evidence 指针指向的 10 份记录全部存在且 JSON 可解析；output_path 与 supporting_logs 均存在。

结论：三处文档（运行记录 note、任务 note、README 段）的提交号、摘要前缀、数字、文件名均准确；证据指针有效。

### 4. 门禁 —— 与申报的中间态一致

做法：在 /tmp/fh-review-chg010-b @ ddb3e59 运行 `python3 tools/check_specs.py`。

观察：exit=1，**22 条 FAIL**，全部可归因于 8 份绑旧摘要的独立审查记录：
- task-001-review-12 / task-003-review-5 / task-004-review-4：各 4 条（规约过期 ×2 + 缺当前代码证据 ×2——其 code_digest 0ffddea6… ≠ 当前 TASK 范围 fd438e97…，且 done 分支把 evidence 清单校验两遍，行数翻倍）；
- task-002-review-10 / task-005-review-chg009 / task-006-review-2 / task-007-review / task-008-review：各 2 条（仅规约过期 ×2，其 code_digest 6fa53977… 仍与当前一致）。
- 3×4 + 5×2 = 22。重复行来自 validate() 对 done 任务的 evidence() 两次调用（见 IR10A-01）。
- **五份运行记录（task-002-integration-t6、task-005-integration-t6、task-006-integration、task-007-device、task-008-device）零 FAIL**；六份重绑后的服务端 contract/integration 记录零 FAIL；切片 ready 审查（001/002/006）零 FAIL。

结论：与 changes/010 §9 申报一致——FAIL 全部来自八份旧审查记录（中间态），本批增量审查换绑后即应归零；五份运行记录不再报过期。

### 5. 每任务结论

- **TASK-002（AC-003/004/005，SLC-001 Android）**：ready。重绑成立：spec_digest 换绑值实算一致、code_digest 不变且实算一致、cases 对应 AC 原文未动；done 状态、门槛（integration + independent_review）不变。旧审查记录 review-10 绑旧摘要，作为追溯保留无碍。
- **TASK-005（AC-107/114/119，SLC-002 收纳）**：ready。同上；listDocuments 为该任务用例行使的操作，但其变化（可选参数、可选响应键）为追加式，不带搜索条件时行为不变（切片 002 指向句与 openapi 描述一致），AC 原文未动，无重审必要。
- **TASK-006（AC-102/110/120，SLC-002 核对）**：ready。同 TASK-005；识别相关口径（INV-007）原文未动，新增的识别正文仅为派生数据扩展，不改变已验收行为声明。
- **TASK-007（AC-403，模拟器 normal 设备验收）**：ready。device 记录只换 spec_digest；设备验收环境/模式口径（DEC-023~025）未动；allowed_paths 自审查基准 e7b5668 起严格零改动；AC-403 原文未动。
- **TASK-008（AC-404，模拟器 normal 设备验收）**：ready。同 TASK-007；AC-404 原文未动，更正数值/旧版本日期对话框的验收语义未被 CHG-010 触碰。

## 发现清单

| ID | severity | blocking | 位置 | 问题 | 最小修法 |
|----|----------|----------|------|------|----------|
| IR10A-01 | info | 否 | tools/check_specs.py validate()（done 分支与 in_progress/done 分支对同一 evidence 清单各调用一次 evidence()） | 门禁把 done 任务的每条过期证据报两遍：ddb3e59 上 8 份旧审查记录产生 22 条 FAIL 行（3 份另有代码不匹配），行数不能直接当作记录数，且 FAIL 消息不带证据文件名，归因需读源码 | 下次触碰 tools/ 时去掉 done 分支的重复校验或在 FAIL 消息中附证据文件名 |
| IR10A-02 | info | 否 | evidence/task-007-device.json、evidence/task-008-device.json 的 note 字段 | 本次是新增 note 字段（两份记录此前无 note）且句首带一个前导空格，与 TASK-002/005/006 的「既有 note 末尾追加」形态不一致；内容核对无误，仅形态差异 | 无需改动；下次触碰该两份记录时去掉前导空格即可 |
| IR10A-03 | info | 否 | evidence/task-002-integration-t6.json、task-005-integration-t6.json、task-006-integration.json 的 note「代码与测试零改动」 | 30ccd96→ddb3e59 间 allowed_paths 内并非字面零文件变化：tests/android/README.md 在 e7b5668（CHG-009 审查收口）改了一句措辞——已在 review-10 台账 IR10A-02 披露，且 .md 在代码清单排除项内、代码摘要不受影响；「零改动」在摘要意义上成立，按字面「allowed_paths 内零文件变化」读不成立 | 无需改动；如需更精确，未来 note 可写「摘要范围内零改动」 |

## 局限

1. **未重建、未重跑任何 Android / 设备测试**。代码未变（code_digest 实算一致），重建与重跑不在本次范围；五份运行记录所载测试结果的可信度依赖「代码与日志未变」这一经摘要核验的前提，而非本轮重新执行。
2. 摘要与门禁均在 Linux x86-64 一次性克隆上实算；代码清单排除项（.md、.pyc、local.properties、.kotlin 等）以 specs/snapshot-inputs.json 现值为准。
3. 门禁 FAIL 行与证据文件的对应关系系通过阅读 validate() 源码与逐记录摘要比对推得（工具输出本身不带文件名），见 IR10A-01。
4. TASK-001/003/004 六份重绑运行记录与三份切片就绪记录的事实核对（2abb344 重跑、契约 4/4、集成 43/43 等）不在本报告范围；本报告只核到它们在门禁中不再报过期。
5. 30ccd96/e7b5668 基准取自审查记录 environment 字段的文字记载；记录无机器可读的提交号字段，无法进一步机械验证该文字与记录生成时刻的一致性（两提交均为 ddb3e59 祖先且在其上核对通过）。
6. changes/010 §8 申报的 SLC-006 就绪审查两轮结论（reviews/006-slice-readiness*.md）与本报告的增量审查是两件事；本报告不重复就绪审查的语义审查，只核对规约变化对五个既有任务的影响。
