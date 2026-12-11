# CHG 010 SLC-006 细化：查档搜索、指标趋势与各自关注

- 日期：2026-12-11（用户决定的原话与时间戳见第 2 节）
- 触发：用户（关注项归属的选择）；工程（把已独立审查过的草案落为规约）
- 性质：SLC-006 由 outline 细化；新增 5 个操作并细化 listDocuments；新增 DEC-026（用户）、DEC-027（工程）；新增 AC-601~620 与 AC-405；登记 TASK-009~012。不扩大首版范围
- 状态：规约批次已落（SLC-006 为 specified）；就绪审查、证据重绑与独立审查见第 7、8 节

## 1. 变更ID与原因

CHG-010。RQ-007（成员查档与全家搜索）、RQ-008（可配置指标趋势）此前只有边界用例 AC-104/106 和一份讨论稿（changes/proposals/010-search-and-trends.md，提交 d140f5b）。草案经独立审查后只剩一个产品选择：关注项是全家共享还是各账号自选。用户已选定，据此把行为写进 OpenAPI、验收场景与任务登记，供后续实现。

## 2. 用户指令或工程依据

原话（逐字，取自会话记录，时间均为 UTC+8）：

- 主代理，2026-12-10 14:10:30：「有一个会影响日常使用的选择需要你定：**妈妈在孩子的档案里点了「关注血红蛋白」后，爸爸打开孩子的档案，也应该自动看到这个关注项吗？**
  1. **各自关注（建议）**：两人能查到相同的报告，但各自选择最常看的指标。
  2. **全家共享关注**：一人添加或取消关注，所有家人的关注列表一起更新。」
- 用户，2026-12-10 22:45:40（手机端）：「1」。当轮因上下文压缩失败未完成。
- 用户，2026-12-11 10:06:20（网页端）：引用上一条回复的首句后回复「1」。

含义：选项 1，关注项按账号各自保存，记为 DEC-026。其余行为（匹配规则、日期区间、散点不连线、分组口径、50 项上限等）是工程选择，记为 DEC-027，均在 DEC-009/014/017/018 之内，可逆。

## 3. 原行为与新行为

原：listDocuments 只按患者、待归档、类型、待核对过滤；没有指标与关注相关操作；AC-104/106 只有边界描述；关注项归属未定。

新：

1. listDocuments 增加 q、dateFrom、dateTo 与可选 match。关键词按字面子串、不区分字母大小写匹配标题、当前归属患者的称呼、已确认机构、已确认项目名与识别正文；日期按精度展开为区间，完整落在筛选区间内才命中；每份资料最多一个命中（标题 > 患者称呼 > 机构 > 项目名 > 正文），片段只取该资料自己关联的文件与页段；默认过滤折叠副本；排序与游标规则不变，游标绑定搜索条件。不带搜索条件时行为与 SLC-002 完全一致。
2. 新增 listIndicators、getIndicatorResults：按项目名与单位分组，只计当前患者、在档且未折叠资料的已确认观察值；只有日精度且为完整十进制数值字符串的结果可画散点，不连线、不平均、不推算变化幅度；其余结果按原文列出。
3. 新增 listFollows、followIndicator、unfollowIndicator：按（账号、患者、项目名、单位）保存，只存选择不存读数；每位患者每账号最多 50 项；其他账号的关注项一律 404。
4. 识别端口增加可选逐页正文，作为资料的派生数据保存，随资料清除而清除；只以搜索片段出现。
5. 新增 AC-601~620（服务端与 Android）与 AC-405（模拟器验收）；登记 TASK-009~012。
6. SLC-006 的需求映射由 RQ-003/004/007/008 调整为 RQ-001/002/007/008/014。RQ-003（档案独立于账号）与 RQ-004（批量收纳）已由 SLC-001/002 交付并在那里验收，SLC-006 没有对应的验收场景，保留会形成无证据的映射；RQ-001/002/014 对应新增的 Android 用例与跨家庭隔离用例。

## 4. 影响的RQ、INV、SLC、operationId、AC、TASK

- RQ：001、002、007、008、014（SLC-006 的验收场景）。
- INV：001、004、007、008（SLC-006）；listDocuments 另标 INV-008。搜索的重复折叠规则行使 INV-009（不变量仍由 SLC-002 主有，不列入 SLC-006 的不变量清单；AC-605 标注 INV-009）。
- SLC：006（outline → specified）；005 增 AC-405；002 的切片文件加一句指向（listDocuments 默认行为不变）。
- operationId：listDocuments（细化）、listIndicators、getIndicatorResults、listFollows、followIndicator、unfollowIndicator。契约版本 0.2.1 → 0.3.0，共 26 个操作。
- AC：新增 AC-601~620、AC-405；AC-104/106 原文不变。
- TASK：TASK-009（服务端查档搜索）、TASK-010（服务端指标分组、趋势结果与关注）、TASK-011（Android 查档、全家搜索、指标视图与关注）、TASK-012（Android 模拟器验收）。
- DEC：026（用户）、027（工程）。domain.md、README.md 同步。

## 5. 是否改变共享/删除/费用/首版范围及已有授权依据

- 共享语义：不改变家庭共同可见的资料与观察值。新增的关注项是账号私有数据，依据为用户 2026-12-10 与 2026-12-11 的选择（DEC-026）。
- 删除语义：不改变。取消关注不删除任何资料；识别正文是派生数据，随资料清除（与既有「清除时删除原件、观察值与派生数据」一致）。
- 费用：无新增。不引入搜索引擎或向量库，直接查询 PostgreSQL。
- 首版范围：不扩大。SLC-006 在 DEC-019 的切片清单内，RQ-007/008 为用户已确认需求。
- 授权：不需要新的用户授权。

## 6. 数据迁移、兼容、异步任务与回退影响

- 迁移：TASK-009 增加识别正文表，TASK-010 增加关注表；均为新增表，不改既有表结构。
- 兼容：listDocuments 的新参数与 DocumentSummary.match 均为可选，旧客户端不受影响；生成契约按 openapi.json 重新生成后为纯追加：既有 21 个操作中仅 listDocuments 有行为性变化，另 4 个操作（completeUpload/deleteDocument/restoreDocument/removeDuplicate）的响应 schema 因内联 DocumentSummary 的新可选键 match 而纯追加，其余 16 个不变。
- 异步任务：识别执行器写回时保存正文，写回前核验任务与资料状态（已删除或已清除则丢弃），沿用现有写回事务。
- 回退：移除新操作与新表即可。关注项与正文都是可重建或派生的数据，没有不可逆迁移。

## 7. 需要重验或失效的证据

规约摘要变为 650cdfa1…（中间值 424c7ba1…、e7443698…、bae697a3… 只留在就绪记录 history），任务定义摘要变为 21d9cda9…（变化只有新增 TASK-009~012，TASK-001~008 的定义字段未动）。全部已完成任务的证据与 SLC-001/002 的就绪审查按规约过期：

- SLC-006：首次就绪审查，两轮均 ready，记录 reviews/006-slice-readiness.json。
- SLC-001/002：任务定义摘要与契约变化（listDocuments 追加搜索参数与 match），做就绪重绑复核。
- 服务端 TASK-001/003/004：在干净检出 2abb344 重跑 contract / integration 并重绑（契约 4/4、集成 43/43；范围内的代码变化只有重新生成的 contract.generated.json），随后做增量独立审查。
- Android TASK-002/005/006 与设备 TASK-007/008：代码未变（6fa53977…），只换规约摘要并复核。

结果登记于各任务 note、reviews/ 与 evidence/，见第 8、9 节。

## 8. 独立审查结论、遗留问题

切片就绪（SLC-006）：

- 第一轮（reviews/006-slice-readiness.md，所审 df94149）：ready，0 阻断、7 项非阻断 IR6R-01~07；全部处置于 5524091（IR6R-05 为收口时序处置）。
- 第二轮（reviews/006-slice-readiness-round2.md，所审 5524091）：ready，第一轮 7 项全部已解决，新增 3 项 info：IR6R2-01（截断子分支无决定性夹具）与 IR6R2-03（资格撤销后同键重放 404 无用例）延后到 TASK-010 实现时补用例；IR6R2-02（游标句未申报但核对无误）已在就绪记录说明。

SLC-001/SLC-002 重绑：两轮就绪审查员的附带结论均为 rebind_ready（覆盖到 e7443698…）。其后两次摘要变化——SLC-006 翻 ready（bae697a3…）与契约示例格式修正（650cdfa1…）——由主代理换绑，未经审查员复核，交 CHG-010 重绑复核独立核对——复核已出：SLC-001、SLC-002 均 rebind_ready（见下）。

契约示例格式修正（主代理，翻 ready 之后）：证据重取时契约测试首次对 0.3.0 运行即失败（3/4）——SLC-006 五个新操作的响应示例缺 value 包裹。修正只补包裹、示例值未变，剥离 examples 后 openapi 新旧深度相等；失败日志 evidence/chg010-contract-attempt1-failed.log。该修正未经就绪审查员复核；CHG-010 重绑复核（另一审查员）对两次换绑的独立核对结论为 ok：db69c03 实算摘要与第二轮干跑预告一致，2abb344 剥离 examples 后深度相等、示例值未变、恰 5 处补 value 包裹、生成物仅 sourceSha256 一行变化。

实现任务的增量独立审查：

- Android 与设备侧 TASK-002/005/006/007/008（reviews/010-android-rebind.md，所审 ddb3e59，操作日志 evidence/task-0025678-rebind-chg010.log）：五任务均 ready、0 阻断。allowed_paths 内代码摘要经一次性克隆实算仍为 6fa53977…（30ccd96..ddb3e59 仅 tests/android/README.md 在 e7b5668 改过一句措辞，.md 不进代码摘要）；CHG-010 的规约变化未触及这五个任务的 AC、定义字段与 DEC-023~025，listDocuments 的追加式变化不带搜索条件时行为不变。审查记录换为 task-002-review-11 / task-005-review-chg010 / task-006-review-3 / task-007-review-chg010 / task-008-review-chg010。未重跑 Android / 设备测试（重绑复核，不是重新执行）。新增三条 info：IR10A-01（门禁对 done 任务的过期证据重复报 FAIL 行、FAIL 消息不带文件名）延后；IR10A-02（两份 device 记录 note 句首空格）与 IR10A-03（三份集成记录「代码与测试零改动」按字面读不成立，应为「代码摘要范围内零改动」）已由主代理登记时按审查员最小修法修正，纯 note 字段、未经审查员复核。编号说明：审查员新增的 IR10A-* 与 TASK-002 第 10 轮台账（CHG-009）的两条 IR10A-01/02 前缀相同、所指不同——主代理派工简报起编时未查台账；报告原文未改，记录内以 origin 字段区分。
- 服务端 TASK-001/003/004（第十三 / 六 / 五轮）与 SLC-001/002/006 就绪重绑复核（reviews/010-rebind.md，所审 ddb3e59，操作日志 evidence/slc-readiness-review-chg010-rebind.log）：三任务均 ready、0 阻断；SLC-001、SLC-002 rebind_ready；SLC-006 翻 ready 后两次换绑（db69c03、2abb344）核对 ok。审查员在一次性克隆检出 ddb3e59 实算 SPEC 650cdfa1… / TASKDEF 21d9cda9… / CODE fd438e97… 与六份运行记录逐字节一致，独立复跑构建后 git status 干净（生成物可重现）、契约 4/4、集成 43/43（43 个用例标题与 CHG-009 日志逐条相同，IR9R-05 本次未触发）；listDocuments 的变化为追加式，SLC-001 切片文件空 diff、SLC-002 切片文件只加两句指路句，既有 45 条 AC 原文未动，无行为条款需要重审。审查记录换为 task-001-review-13 / task-003-review-6 / task-004-review-5，三份就绪记录追加审查员条目。新增四项非阻断文档精度类：IR10R-01（SLC-001 就绪记录换绑条目把 getPatient 误写为 getFamily）、IR10R-02（SLC-002 就绪记录换绑条目「7 个既有 parameters 定义」应为 17 个）、IR10R-03（contract note 与本文件 §4「既有 21 个操作形状不变」对生成物不精确——4 个既有操作的生成块因内联 DocumentSummary.match 纯插入；5d5f045 提交信息里的同一句不可改，以该条留痕）、IR10R-04（§9 提交链漏列 5d5f045）；四项均由主代理登记时按审查员最小修法修正，未经审查员复核。执行偏差：派工简报指定的日志名 evidence/slc-readiness-review-chg010.log 已被 SLC-006 第一轮就绪审查日志占用，审查员改写为 …-rebind.log，未覆盖既有证据。

遗留：IR9R-05（集成夹具收尾竞态，本次重跑未触发）留到 TASK-009 触碰 tests/integration 时带变红→复绿证明一并加固；IR6R2-01/03 延后到 TASK-010；IR10A-01（门禁重复 FAIL 行且不带文件名，tools/**/*.py 计入规约摘要，现在改会使全部证据再次过期）留到下次触碰 tools/ 的批次。

## 9. 当前文件快照及执行证据

- 提交链：df94149（规约批次）→ bf818d0（第一轮审查归档）→ 5524091（规约修订）→ 81edd3d（第二轮审查归档）→ db69c03（SLC-006 翻 ready 与就绪记录）→ 5d5f045（生成物重生成）→ 2abb344（契约示例格式修正与生成物）→ ddb3e59（证据重绑，中间态）→ f1fadff（登记 Android 与设备侧五任务的增量审查，中间态：服务端三份待换）→ c6b0e9c（登记服务端三任务增量审查与就绪重绑复核，八份审查记录全部换新）→ 本提交（收口：EV-SPEC-013 基线检查回填）。
- 规约摘要 f5766001… → 650cdfa1…；任务定义摘要 9ef68f11… → 21d9cda9…。
- 执行证据：干净检出 /tmp/fh-clean @ 2abb344（git status 干净）——构建后生成物逐字节未变；契约 4/4、集成 43/43，日志为 evidence/task-001、003、004 的 contract.log 与 integration.log；首跑失败（5d5f045，契约 3/4）日志 evidence/chg010-contract-attempt1-failed.log。Android 与设备运行证据只换规约摘要。
- 门禁：ddb3e59 上 check_specs 报 22 FAIL，全部来自八份绑旧摘要的独立审查记录；f1fadff 换掉五份后剩 12 FAIL，全部来自 TASK-001/003/004 的三份旧审查记录（规约过期 + 代码不匹配，门禁对 done 任务重复校验故各报两遍）；c6b0e9c 再换三份后 0 FAIL。EV-SPEC-013 基线检查在 c6b0e9c 上重跑（2026-12-11T12:48:09+08:00）：check_specs PASS（SPEC 650cdfa1…、TASKDEF 21d9cda9…），检查器自测 36/36、132.4s、退出 0；记录为 evidence/baseline-check.json/.log，EV-SPEC-012 存档为 baseline-check-012.json/.log。

## 10. 实现与验证（SLC-006 服务端：TASK-009 / TASK-010，2026-12-11）

- 运行态：86d2018 把 TASK-009 / TASK-010 翻 in_progress（SLC-006 已 ready；阻断决策 DEC-004/010/012/026/027 均已采纳）。
- 实现提交 91f3d7a（范围 services/api/ 与 tests/integration/）：listDocuments 的 q / dateFrom / dateTo 与 match（DEC-027：去首尾空白、≤120 码点、字面子串不区分字母大小写，匹配标题 > 患者称呼 > 机构 > 项目名 > 正文并给片段；日期按精度展开后完整落入才命中；搜索条件并入游标 filter 摘要）；识别结果可带逐页正文，作为派生数据写 page_texts（迁移 v4；同一次识别整体替换、单页上限 20000 码点、页码须落在该资料原件的引用页段内且同页唯一，否则任务 failed recognition_unavailable 一行不写；资料不在档时 failed document_deleted）；指标与关注五个操作（迁移 v5：按项目名 + 单位分组、仅日精度 latest、结果不翻页取 1001 判截断；关注按账号 + 患者 + 项目名 + 单位保存，每患者每账号上限 50，取消后幂等键墓碑化）。
- 实现中发现并修复 1 处缺陷：指标结果「来源页」的原件子查询在多份原件覆盖同一页时触发标量子查询多行错误（503）。改为「覆盖该页的原件引用恰有一条时才给出来源」，由 AC-607 用例钉住（修复前该用例 503）。首版用 min(uuid) 不可行（PostgreSQL 无此聚合，42883），故用 case count(*) when 1 then (array_agg(...))[1] end。
- 夹具收尾加固 IR9R-05（reviews/009-readiness-rebind.md 遗留）：pg-pool 3.14 的 end() 在连接真正关闭前回调，紧接 embedded-postgres 快速关库会偶发杀掉仍在处理 Terminate 的后端，无人监听的 error 事件把通过写成失败。harness.mjs 现在 pool.on(error) 兜底（运行期间照旧抛出，仅收尾阶段降为 stderr 记录），并用一条控制连接等服务端确认本库无其他客户端连接后再关库。变红→复绿证明在合入前的暂存副本上做：给 Client.prototype.end 加临时补丁把 Terminate 推后 300ms（保留完成语义），修复前 3/3 运行响亮失败（FATAL 57P01 terminating connection due to administrator command，文件级失败、无断言失败），修复后同一补丁下 3/3 通过、去掉补丁后通过；补丁未入库，修复代码与 91f3d7a 逐字节一致。日志 evidence/slc006-ir9r05-teardown-red.log / -green.log。
- 执行证据（最终绑定在 d20a811 上重取；此前的 32bfd9f 是 91f3d7a 上的首取、0caf6c0 是 094d77b 上的重取，均因补 / 修测试而作废重跑）：干净检出 /tmp/fh-clean @ d20a811（运行前 git status 干净；构建后生成物逐字节未变，26 操作、sourceSha256 cf2c2e5e…）——契约 4/4、集成 69/69（slc001 15 + slc002 12 + slc002-review 16 + slc006-search 8 + slc006-pagetext 6 + slc006-indicators 6 + slc006-follows 4 + slc006-propagation 2；117.7s，日志无 FATAL）。TASK-009 / TASK-010 的 contract + integration 四份记录登记；TASK-001/003/004 的六份运行记录重绑（SLC-001/SLC-002 的 43 项断言逐字未变且全部通过；本次重绑同时把三份集成记录里的关库信号链表述改准，IR12I-01）。范围内代码摘要 fd438e97… → 1e105241…（五任务 allowed_paths 相同，干净检出上实算一致；中间值 d2df4b14…（91f3d7a）、06193e59…（0caf6c0）不再引用）。
- 就绪复审第二轮延后到 TASK-010 的两项已补齐（094d77b）：IR6R2-01 截断子分支的决定性夹具——AC-615 用例用 1200 个互不相同的起始日 + 同日追加 + 两条未知日期，按 id 序列精确断言保留的 1000 条；IR6R2-03 资格撤销后的同键重放——AC-611 用例：撤销后拿撤销前那次关注的幂等键重放同样 404、不返回首次结果、不标重放，恢复资格后关注项仍只有原来那一项且同键重放返回首次结果（资格先于重放，INV-008）。变异证明：把 requirePatient 挪到重放判断之后该用例变红（撤销后重放得 201），日志 evidence/slc006-ir6r2-03-mutation-red.log。
- 门禁：91f3d7a 上 18 FAIL（六份运行记录与三份独立审查记录绑旧代码摘要）；32bfd9f 重绑运行记录后 6 FAIL，余下全部来自 TASK-001/003/004 的三份旧审查记录（门禁对 done 任务重复校验故各报两遍，IR10A-01）。
- 独立审查第一轮（reviews/011-slc006-implementation.md，所审 0caf6c0；审查员 claude-sonnet-5-5 via T3 delegate，2026-12-11 16:12–16:52；操作日志 evidence/slc006-implementation-review.log）：TASK-009 / TASK-010 **ready**、0 阻断；TASK-001/003/004 rebind_ready；IR9R-05 判 closed，IR6R2-01、IR6R2-03 判 resolved（reviews/001-slice-readiness.json、006-slice-readiness.json 已按判定登记状态）。非阻断 4 项：IR11I-01（high，测试缺陷）、IR11I-02（low，测试缺口）、IR11I-03（low，文档数字不实）、IR11I-04（info，已声明的取舍）。第一轮记录 evidence/task-009-review.json / task-010-review.json 绑 0caf6c0 的代码摘要 06193e59…，仅作追溯、不挂 tasks.json。
- IR11I-01 / IR11I-02 由主代理按最小修法修复（d20a811，仅两份测试文件；**未经审查员复核**，留痕同 IR10R-01~04 / IR3T-04 / IR4T-01 先例，交第二轮增量审查核实）：(1) slc006-pagetext「不合规正文」用例原写 `for (const [name, plan] of cases.entries())`——entries() 产出 [序号, 整个数组]，plan 得到的是整个数组而非一条编排，四个子用例在端口校验里抛 TypeError、走的是崩溃 → recognition_unavailable 路径（审查员 M3 变异去掉页码上限全绿）。改为对象数组 + `for (const c of cases)`（本句原写 `for (const [name, plan] of cases)`，随第二轮登记按 d20a811 实况更正），每个子用例只违反一条规则并配一个同形状的合规对照组，逐个断言留存词不可搜、此前的正文不动；修后做变异证明时又暴露「页码下限（pageFrom）」没有任何用例钉住（M3b 存活），补第五条「页码低于引用页段起点」。(2) slc006-search 在 AC-601 名下补一条大小写错位命中用例（五类来源；match 仍按原文给片段与 start；只折叠大小写，`elodie`、全角 `ＣＴ` 不命中）。审查员建议延后到下批，因一行修法不足以关掉 IR11I-01（下限缺口）而选择本批直接修复，代价是五任务共同代码摘要再变一次、证据重取。
- 变异证明（d20a811 的测试 + 91f3d7a 的实现，暂存副本 /tmp/fh-slc006 源码与主仓逐字节一致；逐变异体构建 → 跑对应测试文件 → 还原 → 重建；未变异对照 14/14 绿）：M1（来源一侧去掉 lower()）、M1b（关键词一侧去掉 lower()）、M3（去页码上限）、M3b（去页码下限）、M4（20000 码点上限 +10）、M5（去同页唯一）、M5b（去来源归属）共 7 个变异体全部变红，日志 evidence/slc006-ir11i-01-02-mutations.log。其中 M5 / M5b 的变红方式是执行器在写回阶段撞数据库唯一约束 / 外键后崩溃、任务停在 processing 直至用例超时（断言「超时：任务 … 终态」），不是干净的 failed——记观察项 IR11P-01（info）：resultViolations 是第一道防线、数据库约束是第二道，不构成假通过，不改实现。
- IR11I-03 更正：集成用例拆分实为 slc001 15 + slc002 12 + slc002-review 16（+ slc006-*）；本节此前写的 14 / 11 / 18 与 task-009-integration note 写的 14 / 11 / 15 均不实（总数 68 属实），已随本次重绑更正；91f3d7a 的提交信息不可改，沿 IR10R-03 先例以审查记录留痕。另记两处送审材料与仓库的偏差（审查局限项）：送审任务书申报实现 23 个文件，实测 22 个（14 改 + 8 新）；`specs/invariants.json` 不存在，SLC-006 引用的 INV 位于 specs/requirements.json。
- IR11I-04（info）维持 open：搜索自检在「小写化改变码点长度」的字符（如 İ）下偏移漂移按未命中处理，宁漏报不错报，代码注释已声明；待下次触碰规约时在 AC-601 名下入档。
- 第二轮增量审查（reviews/011-slc006-implementation-2.md，所审 6cca409；审查员 claude-sonnet-5-5 via T3 delegate，2026-12-12 06:38–06:52；操作日志 evidence/slc006-implementation-review-2.log）：TASK-009 / TASK-010 **ready**、0 阻断、0 新增发现。审查员在一次性克隆独立重做 7 个变异全部变红、逐轮与入库变异日志一致（第一轮省略的 M4 / M5 补齐）；复跑契约 4/4、集成 69/69（115.1s，同机负载差异）；十份运行记录逐字段核对一致；TASK-001/003/004 rebind_ready（0caf6c0 之后的触发因子为且仅为两份 slc006 测试文件）。IR11I-01 / IR11I-02 / IR11I-03 判 resolved；IR11I-04 维持 open（info）；IR11P-01 核实收口：机理属实、变异仍被捕获、无假通过，接受「不改实现」，并在台账留备忘——页码区间与 20000 码点两条规则没有数据库约束兜底，不合规正文用例是唯一防线。第一轮报告「恰 20000 码点的接受侧用例」在 0caf6c0 上实为 19996 码点，d20a811 已改为恰 20000（追溯记录保留原文）。
- 登记（主代理）：task-009-review-2.json / task-010-review-2.json 取代第一轮追溯记录挂入 tasks.json；TASK-001/003/004 的审查记录换为 task-001-review-14 / task-003-review-7 / task-004-review-6（findings 逐字沿袭、状态不变；IR12I-01 所指的关库信号说明已随本次重绑在运行记录改准，条目留待其触及的文档批次收口）；门禁 0 FAIL，TASK-009 / TASK-010 转 done。审查员交付的登记 JSON 有两处出入，主代理登记时更正并在 task-009-review-2.json note 留痕、未经审查员复核（审查员报告原文未改）：笔误「第二轮融资核」；M3b 的归属——它是主代理修后变异证明里新做的变异体，第一轮报告的变异检查表未列。编号提示：TASK-001 台账的 IR11I-01（info，出自其第十一轮审查）与 SLC-006 实现审查的 IR11I-01（high）同号异物——「审查文件序号」会撞上「某任务的轮次」，后续新发现项的编号须避开。
- 基线 EV-SPEC-014（登记提交 326227d，工作区只差本记录的归档与新日志；运行自 2026-12-12T07:07:01+08:00 起）：check_specs PASS（SPEC 650cdfa1…、TASKDEF 21d9cda9…；TASK-009 / TASK-010 转 done 后的完成证据规则一并校验），检查器自测 36/36、144.5s、退出 0；记录 evidence/baseline-check.json / .log，EV-SPEC-013 存档为 baseline-check-013.json / .log。
- 遗留：IR11I-04（info，待下次触碰规约时在 AC-601 名下补边界说明或断言）、IR6R2-02（info）、IR10A-01（info，待下次触碰 tools/）；两任务 AC 状态保持 specified（夹具身份、可编排识别端口，不代表真实登录或真实 OCR 识别质量）。未覆盖：真实 OCR、真实登录（DEC-005 仍 open）、对象存储、多实例部署、并发同键关注与第 50/51 项竞态（事务级咨询锁经代码审读与规约比对，无并发压测）。下一步 TASK-011（Android 查档、趋势与关注客户端）、TASK-012（模拟器验收）。
