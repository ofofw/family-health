# SLC-006 服务端实现独立审查·第二轮增量（IR11I-01/02 修复复核 + 重取证据复核 + 文档更正核对）

- 所审提交：**6cca409**（全 SHA `6cca409b13080a5b600a195bbec5c15add71b737`，主仓 HEAD）。增量范围 0caf6c0 → 6cca409，提交链 0caf6c0（第一轮所审）→ 5c86054（第一轮报告与日志入库）→ **d20a811**（全 SHA `d20a8110f88d2eb05466948b299ea16d170e6921`，IR11I-01/02 测试修复 + 变异日志）→ **6cca409**（证据重取重绑 + 第一轮审查记录追溯 + 就绪记录状态登记 + 文档更正）。范围经 `git diff --stat` 自行核实：d20a811 只改 `tests/integration/slc006-pagetext.test.mjs`、`slc006-search.test.mjs` 与新增 `evidence/slc006-ir11i-01-02-mutations.log`；6cca409 只改十份运行记录、新增两份第一轮审查记录、两份就绪记录、changes/010 §10（9 行）与 evidence/README（4 行）；**`git diff 91f3d7a..6cca409 -- services/api/src` 为空——实现源码自 91f3d7a（全 SHA `91f3d7a71d928e627254ae84ca1643e7bd199196`）起未变，核实**。
- 审查员：claude-sonnet-5-5 via T3 delegate（独立于实现代理 pi/glm-5.4；本轮为对第一轮（reviews/011-slc006-implementation.md，所审 0caf6c0，全 SHA `0caf6c0805787fd341edc1e5263f3ada23bfa569`）的增量复核，非对修复文本的单纯确认——7 个变异全部独立重做）
- 开始时间：2026-12-12T06:38:06+08:00；结束时间：2026-12-12T06:52:38+08:00
- 审查日志：evidence/slc006-implementation-review-2.log
- 一次性克隆：/tmp/fh-review-slc006-r2（checkout 6cca409，CLONE_OK 2026-12-12T06:38:06+08:00）——**已于 2026-12-12T06:51:41+08:00 确认删除**（`ls /tmp/fh-review-slc006-r2` → "No such file or directory"；主仓 `git status --short` 只出现本报告与本日志两份新产物）
- 机器 1 CPU：全程串行，未并行任何两个 node/npm 进程

## 结论先行

- **TASK-009 `verdict: ready`**（0 阻断；IR11I-01、IR11I-02、IR11I-03 三项经本轮独立核实**关掉（resolved）**；IR11I-04 维持 open（info）；主代理申报的观察项 IR11P-01 经独立重做核实机理属实、无假通过，接受为已申报的工程取舍）
- **TASK-010 `verdict: ready`**（0 阻断；IR11I-03 resolved、IR11I-04 维持 open）
- TASK-001 `rebind_ready`；TASK-003 `rebind_ready`；TASK-004 `rebind_ready`（换绑触发因子核实为且仅为两份 slc006 测试文件）
- 阻断项数：**0**；本轮新增阻断/非阻断发现：**0**（IR11P-01 为主代理在 changes/010 §10 自行申报的 info 观察项，本轮复核后收口；无新发现）
- 摘要实算（一次性克隆、干净检出 6cca409）：SPEC `650cdfa116b236fa88104dfa1f1655bde58718f44e452ca4bc8086fbbbea8aed`、TASKDEF `21d9cda9bd14228c21f215298ca446ca32b2adbe3c9e7143144c6205a59db0e8`、五任务 CODE（allowed_paths 均为 services/api/ + tests/integration/）`1e105241ab5ee1e5ba5a3e968c8fdc2e1a794c47f31f61025d65cce305ce0895`——与十份记录绑定值逐字节一致
- 复跑（克隆内）：契约 4/4（3.1s）、集成 **69/69**（duration_ms 115064.5，fail/cancelled/skipped/todo 均 0，grep -ci fatal=0）；门禁恰 6 FAIL（TASK-001/003/004 三份旧审查记录 ×2，IR10A-01 形态再现，属待换绑中间态）

## 逐项核实

### A. IR11I-01 修复是否真正关掉（做法—观察—结论）

**做法**：读 d20a811 两版测试 diff 与当前文件全文；对照 `services/api/src/recognition/executor.ts` resultViolations（63~82 行）逐子用例核对「只违反一条规则」；独立重做 M3/M3b/M4/M5/M5b 五轮变异（第一轮省略了 M4/M5，本轮补齐）。

**观察**：
- 解构缺陷已除：`for (const [name, plan] of cases.entries())` → 对象数组 + `for (const c of cases)`；plan 现在是一条识别结果编排（fields/observations/pages 全形），不再把整个数组当识别结果返回。
- 五个子用例逐条对照 resultViolations（页码须整数且 ≥pageFrom ≤pageTo、同页唯一、单页 ≤20000 码点、sourceFileId ∈ listSourceRefs 结果）核实**各自只行使一条目标规则**：页码越界（page=2，pages=1 的 PDF → pageTo=1，其余合规）；同页重复（两页均 page=1，页码、长度、来源全合规）；超过 20000 码点（5+20000=20005，页码/来源/唯一合规）；来源不属于本资料（randomUUID，页码/长度合规）；页码低于引用页段起点（新增第五条：pages=3 的资料经夹具 SQL 把 document_sources 缩到 [2,3]，plan 给 page=1——第一轮 M3b 存活暴露的下限缺口由此钉住）。末页承载「此前的正文」的编排保证 narrow 后留存词仍在引用页段内。
- 对照组 `PT3-对照` 与各子用例同一形状且合规（自己的原件、引用页段内的第 1 页、单页、短文本），断言 complete + 观察值写入 + textsOf + 可搜——排除「失败来自编排方式本身」的假红；用例结尾再断言对照组仍可搜，排除失败波及别资料。
- 断言独立于实现输出：五条全部为字面量/夹具自构（leak 词、texts 数组、逐条独立留存词的 hit 期望）；期望片段算法（window()）在夹具内按切片规则独立重算，未读实现。
- 边界用例 PT3-EDGE 改为 `'字'.repeat(19994)+'结尾的目标词'` = **恰 20000 码点**（0caf6c0 时为 19990+6=19996，并非恰 20000——第一轮报告「恰 20000 码点的接受侧用例真实行使」中「恰 20000」一句在 0caf6c0 上不准确，「行使」为真；d20a811 一并补准，偏差已消除，第一轮追溯记录保留原文不改，沿 IR10R-03 先例以本段留痕）。
- 独立变异重做五轮（每轮 build exit 0 → 单文件 node --test → 还原）：M3 红（`页码越界：任务失败`）、M3b 红（`页码低于引用页段起点：任务失败`）、M4 红（`超过 20000 码点：任务失败`）、M5 红且测试日志内见 `duplicate key … "document_page_texts_pkey"`、M5b 红且见 `violates foreign key constraint "document_page_texts_document_id_source_file_id_fkey"`（M5/M5b 为超时式变红，见 IR11P-01）——**与入库变异日志逐轮一致**。

**结论**：IR11I-01 **真正关掉**。四条旧规则 + 新补的下限规则全部有用例真实行使，变异全部变红且变红方式（干净断言失败 vs 超时）与入库日志一致。

### B. IR11I-02 修复是否真正关掉（做法—观察—结论）

**做法**：读新用例全文；对照 openapi SearchQuery description、DEC-027(1)、切片 006:13 的原文；独立重做 M1 / M1b。

**观察**：
- 新用例只钉住「字母大小写折叠」：五类来源各以与原文大小写不同的关键词命中（标题 'CT Report ABC'←'ct report abc'、患者 'Élodie Smith'←'éLODIE sm'（含大写 É 的折叠）、机构 'Hôpital AMBROISE'←'hôPITAL ambroise'、项目 'Cholesterol Total'←'CHOLESTEROL t'、正文 'Kinase MB Index'←'mb index'）；match 期望用夹具 `fieldMatch`/`textMatch` 独立给出（片段保持原文大小写、start 按原文码点计，正文例 start=7）；首尾空白照常忽略（'  Mb InDeX  '）。
- 负例明确边界：'elodie'（去重音）不命中 Élodie、全角 'ＣＴ' 不命中半角 CT——**不越界要求**去重音/全半角归一化，与规约原文逐字一致（openapi SearchQuery：「不区分字母大小写；不分词、不做全半角或模糊匹配」；DEC-027(1) 同义；切片 006:13 同）。
- M1（来源一侧去 lower()，8 处全替换）红：tests 8 / pass 5 / fail 3，首条断言 `标题：{"q":"ct report abc"}`；M1b（关键词一侧去 lower()）红：同 3 用例失败，首条 `患者称呼（含拉丁大写字母 É）：{"q":"éLODIE sm"}`——两侧独立变红，**与入库日志逐轮一致**（M1b 下标题用例照常通过，因查询词本就全小写——首条失败落在患者称呼，恰证明两侧都需 lower()）。

**结论**：IR11I-02 **真正关掉**。用例不越过规约边界，两个方向的变异都被钉住。

### C. 证据（做法—观察—结论）

**做法**：克隆内完整复跑（npm ci ×2 → build → test:contract → test:integration）；十份记录逐字段核对；日志 md5、时刻自洽、用例拆分、duration 全查；摘要与门禁实算。

**观察**：
- 复跑：`git status --short` 构建后为空（生成物可重现，26 操作、sourceSha256 cf2c2e5e570a…）；契约 4/4 exit 0（duration_ms 3145.071509）；集成 69/69 exit 0（duration_ms 115064.546493，无 FATAL；证据申报 117.7s / note「约 118 秒」，同机单 CPU 负载差异，不影响结论）。
- 同一次运行佐证：五份 contract.log md5 同为 `a4c98a166c2bd9ad2a197ac50beed2e6`、五份 integration.log 同为 `4a2204bca1e30ee9660953edf9fb9526`。
- 字段逐项（十份）：spec_digest/code_digest 与实算一致；cases 与 tasks.json 定义一致（009=AC-601~606,613,614,104、010=AC-607~612,615,106、001=AC-001~014、003=7 项、004=10 项）；command/environment/exit_code=0/output_path 一致；timestamp 带 +08:00 时区且与日志内 [pg] 时刻自洽（契约 06:26:18 → 集成 06:28:17，PG 06:26:21~06:28:12，均在记录时刻之前；且晚于 d20a811 提交时刻 06:25:48、早于 6cca409 提交时刻 06:35:18——证据在 d20a811 树上取得，与申报的 /tmp/fh-clean @ d20a811 相符）。
- 用例拆分逐文件核实（三方互证）：八文件静态 `test()` 计数 15/12/16/8/6/6/4/2 = 69；入库 integration.log 的 69 个用例名与本审查复跑输出逐字节相同且与各文件静态名一一归属；slc006-search（8/8）与 slc006-pagetext（6/6）另经单文件复跑。**note 的「slc001 15 项、slc002 12 项、slc002-review 16 项…与 slc006-* 26 项」、changes/010 §10 与 evidence/README 的八文件拆分均与实测一致——IR11I-03 更正落地**。
- TASK-001/003/004 六份重绑记录：与 0caf6c0 版本结构比对——键序未变、cases 未动、变化仅 code_digest/environment/timestamp/note 四键；note 的编辑 ops 全部为三类：①关库信号链句就地更正（IR12I-01，见 E）；②尾段重绑句就地更新（日期 12-11→12-12、测试补充 094d77b→094d77b/d20a811、检出 @ 094d77b→@ d20a811、68/68→69/69、25 项→26 项）；③末尾追加「本次重绑同时更正上文关库信号链表述（IR12I-01…）。」——旧句其余逐字保留。
- 门禁：`python3 tools/check_specs.py` exit 1，恰 6 FAIL 且形态为三任务各两条同文 FAIL、无文件名（IR10A-01 描述的重复形态再现）；与「三份旧审查记录绑 fd438e97… 的待换绑中间态」申报一致。

**结论**：运行证据真实、新鲜、可复现、与当前摘要一致；十份记录可登记。

### D. 第一轮记录与状态登记是否忠实（做法—观察—结论）

**做法**：逐字段比对 evidence/task-009-review.json / task-010-review.json 与第一轮报告发现清单；核对是否被 tasks.json 引用；核对两份就绪记录的登记与 history。

**观察**：
- task-009-review.json：4 findings（IR11I-01 high / 02 low / 03 low / 04 info），title/detail/recommendation/evidence 与第一轮报告发现清单逐条对应（压缩改写但事实、数字、M3/M1 变异依据一致）；status 保留第一轮时的 open、review_rounds [1]；绑 0caf6c0 的 CODE 06193e59…、SPEC 650cdfa1…；timestamp = 第一轮结束 2026-12-11T16:52:00+08:00；command/environment 如实描述克隆、12 轮变异、IR9R-05 探针与删除确认。task-010-review.json：只带 IR11I-03/04（TASK-009 的两份测试文件发现不属 TASK-010），与第一轮「TASK-010 共享 IR11I-03 与台账沿袭」一致。
- 未挂 tasks.json：specs/tasks.json 的 TASK-009/010 evidence 仅 contract+integration 两键——属实。
- reviews/001-slice-readiness.json：IR9R-05 open→**closed**，evidence 追加 reviews/011 §C/§F 与操作日志，resolution 补写加固内容 + 红/绿 3/3 + 「独立实现审查员…判 closed」——与第一轮 §C 判定一致，无过度声明；history 追加「主代理（按独立实现审查员判定登记）」一条（timestamp 16:52:00，规约摘要未变）。reviews/006-slice-readiness.json：IR6R2-01/03 open→**resolved**（evidence 追加 task-010-integration、变异日志、reviews/011 §B/§F；resolution 补写决定性夹具与 M9/M12 变红——M9/M12 正是第一轮独立执行并变红的变异，判定忠实）；IR6R2-02 未动（维持 open）。两份文件的 diff（43 行）全部为上述内容。
- 忠实度的一个小注：两份追溯记录里 IR11I-01 detail 的「恰 20000 码点的接受侧用例真实行使」沿用了第一轮报告原句——该句在 0caf6c0 上「恰 20000」不准确（实为 19996 码点，「行使」为真）；d20a811 已改为恰 20000，偏差消除，追溯记录按留痕惯例不改原文（见 A）。

**结论**：第一轮记录与状态登记**忠实**，无过度声明。

### E. 文档（做法—观察—结论）

**做法**：对 changes/010 §10 的 9 行 diff 与 evidence/README 末两段逐句核对事实；重算可重算项。

**观察（全部属实）**：
- 「执行证据最终绑定在 d20a811 上重取；32bfd9f 是 91f3d7a 首取、0caf6c0 是 094d77b 重取」——与提交链一致 ✓；「集成 69/69（15+12+16+8+6+6+4+2；117.7s，日志无 FATAL）」——数字逐项实测一致（117.701905s）✓；「26 操作、sourceSha256 cf2c2e5e…」✓（本审查构建输出同值）；「fd438e97… → 1e105241…」✓；「五任务 allowed_paths 相同」✓。
- 「实现源码自 91f3d7a 起未变」——`git diff 91f3d7a..6cca409 -- services/api/src` 为空 ✓。
- IR11I-01/02 修复叙述与两文件实况一致（entries() 缺陷、对照组、第五条子用例、M3b 存活暴露下限缺口、大小写用例、elodie/ＣＴ 负例）✓；「未经审查员复核，交第二轮增量审查核实」留痕属实（本轮即为该核实）✓；「审查员建议延后到下批」与第一轮 IR11I-01/02 的建议一致 ✓（主代理选择本批直接修复并说明代价，方向保守、不属放宽）。
- 变异段：「7 个变异体全部变红」「未变异对照 14/14 绿」——本审查独立重做全部 7 轮一致 ✓；「M5/M5b …撞数据库唯一约束 / 外键后崩溃、任务停在 processing 直至用例超时（断言『超时：任务 … 终态』）」——本审查日志内见 pkey/FK 错误行与同文超时断言 ✓。
- IR11I-03 更正段：旧文档「14/11/18」与旧 note「14/11/15」不实、实测 15/12/16、总数 68（当时）属实——与第一轮实测一致 ✓；「91f3d7a 的提交信息不可改，沿 IR10R-03 先例以审查记录留痕」✓；「实测 22 个（14 改 + 8 新）」——`git diff --stat 86d2018..91f3d7a` = 22 files changed ✓；「specs/invariants.json 不存在，INV 位于 specs/requirements.json」✓（延续第一轮局限项）。
- 「IR11I-04（info）维持 open……待下次触碰规约时在 AC-601 名下入档」——与台账状态一致 ✓；「第二轮增量审查（……）：待出」——本报告即为该项 ✓。
- evidence/README 末两段：「十份为同一次运行、逐字节相同」✓（md5）；拆分数字 ✓；「变异证明日志……7 个变异体全部变红，含修后新暴露的页码下限缺口」✓；「TASK-001/003/004 的三份审查记录仍绑 fd438e97…，第二轮增量审查后换绑」✓（门禁复现）。
- 六份重绑记录的新信号链句（IR12I-01 更正）：「postmaster 收到 SIGINT（fast shutdown）后向各后端发 SIGTERM，后端在处理 Terminate 前收到的是 SIGTERM」——正确区分 postmaster 收 SIGINT 与后端收 SIGTERM，与 IR12I-01 原发现（task-001-review-13：「关库信号说明需区分 postmaster 接收 SIGINT 和后端接收 SIGTERM」）的意图一致，且符合 PostgreSQL fast-shutdown 语义 ✓。

**结论**：两处文档的全部事实性陈述属实。

### F. TASK-001/003/004 换绑（做法—观察—结论）

**做法**：核实换绑触发因子集合；核实三任务行为面与既有断言未动；在新摘要上给出结论。

**观察**：
- `git diff --stat 0caf6c0..6cca409 -- tests/integration/` 只有 slc006-pagetext.test.mjs（+50/-11）与 slc006-search.test.mjs（+34）；slc001/slc002/slc002-review 三文件、harness.mjs、package.json、contract.test.mjs、slc006-fixture.mjs 自 0caf6c0 起**空 diff** ✓；services/api/ 自 91f3d7a 起未变 ✓。触发因子=且仅为两份 slc006 测试文件。
- SLC-001/002 的 43 项行为断言逐字未变（三文件空 diff）且全部通过（69/69 中的 43 项）✓。
- 五任务在新树上实算 code_digest 全部为 1e105241…（同一 allowed_paths）✓；六份运行记录与共享运行（同一次 69/69）一致 ✓。
- 三任务 open 台账条目清单（见 G）本批未触碰。

**结论**：TASK-001 `rebind_ready`、TASK-003 `rebind_ready`、TASK-004 `rebind_ready`——换绑登记时新审查记录（review-14/7/6）逐字带入旧 findings、绑定新摘要即可。

### G. 遗留台账（逐项状态，本批之后）

| 项 | 本批之后状态 | 依据 |
|----|--------------|------|
| IR9R-05 | **closed**（本批登记落地） | reviews/001-slice-readiness.json：status closed + resolution/history 按第一轮 §C 判定登记；加固在 91f3d7a、红/绿日志与独立复核在第一轮完成 |
| IR6R2-01 | **resolved**（本批登记落地） | reviews/006-slice-readiness.json 按 §F 判定登记；AC-615 决定性夹具（91f3d7a）+ 第一轮 M9 变红 |
| IR6R2-02 | open（info） | 文档申报精度项，本批未触碰，维持 open |
| IR6R2-03 | **resolved**（本批登记落地） | AC-611 撤销后同键重放用例（094d77b）+ M12 变红 |
| IR10R-01~04 | resolved（先前登记，本批未触碰） | 001/002-slice-readiness、contract note、changes/010 §4/§9 本批零改动（9 行 diff 全在 §10） |
| IR10A-01 | open（info） | 门禁重复 FAIL 行：本审查复跑再现同形态（6 FAIL = 3 任务 ×2、无文件名）；留待下次触碰 tools/ |
| IR10A-02/03 | resolved（先前登记，本批未触碰） | 两份 device note 与三份集成记录措辞，本批零改动 |
| IR11I-01 | **resolved**（本轮核实） | 修复 d20a811 + 本审查独立重做 M3/M3b/M4/M5/M5b 全部变红（A 节） |
| IR11I-02 | **resolved**（本轮核实） | 修复 d20a811 + 独立重做 M1/M1b 变红（B 节） |
| IR11I-03 | **resolved**（本轮核实） | 两处文档与 note 已更正为实测数字（C/E 节） |
| IR11I-04 | open（info） | 已声明取舍，待下次触碰规约/实现时在 AC-601 名下入档；本次只动测试，不动其状态 |
| IR11P-01 | **resolved（收口为本轮核实）** | 主代理申报的 info 观察项（未入台账，仅 changes/010 §10）：本审查独立重做 M5/M5b 复现超时式变红并从日志中直接见到 `document_page_texts_pkey` / `document_page_texts_document_id_source_file_id_fkey` 冲突——机理属实、不构成假通过（变异仍被捕获），接受「resultViolations 第一道防线、DB 约束第二道、不改实现」的立场；注：页码区间与 20000 码点两条规则**没有** DB 兜底，PT3 用例是唯一防线（M3/M3b/M4 以干净断言失败变红，已证明有效） |
| TASK-001 open 台账（IR9I-01、IR2-02、IR4-04、IR5-04、IR7I-03、IR11I-01 旧〔切片 002 键记录措辞张力，与 SLC-006 IR11I-01 同号异物〕、IR12I-01） | **原样沿袭** | review-13 未被本批触碰；换绑时逐字带入 |
| TASK-003 open 台账（IR3-03、IR3T-02、IR3-05、IR3T-04、IR3-08、IR3-09） | **原样沿袭** | review-6 未被本批触碰 |
| TASK-004 open 台账（IR4-05、IR4-06） | **原样沿袭** | review-5 未被本批触碰 |

## 发现清单

| ID | severity | blocking | status | 位置 | 问题 |
|----|----------|----------|--------|------|------|
| （无新增） | — | — | — | — | 本轮 0 新发现；IR11I-01/02/03 关掉、IR11I-04 维持 open、IR11P-01 为主代理申报并经本轮复核收口 |

**逐条处置（沿袭项的最终 status 与最小修法）**：

- **IR11I-01**（high → resolved）：无进一步动作。round 2 处置：d20a811 修复经本审查独立变异重做（M3/M3b/M4/M5/M5b 全红、逐轮与入库日志一致）核实关掉；对照组与第五条子用例（pageFrom 下限）把第一轮遗留的遮蔽与缺口一并补齐。
- **IR11I-02**（low → resolved）：无进一步动作。round 2 处置：新用例只钉住字母大小写折叠（负例 elodie/ＣＴ 钉住不归一化边界），M1/M1b 双向变红核实。
- **IR11I-03**（low → resolved）：无进一步动作。round 2 处置：changes/010 §10、evidence/README、task-009-integration note 三处拆分数字均改为实测值 15/12/16（+slc006-* 8/6/6/4/2），与本审查三方互证一致。
- **IR11I-04**（info → open，维持）：无本次动作。按第一轮建议，待下次触碰规约/实现时在 AC-601 名下补边界说明或断言（İ 类字符的漏报分支）；本轮只触碰测试，新大小写用例不涉及该分支。
- **IR11P-01**（info → resolved，本轮核实收口）：主代理立场（resultViolations 第一道防线、DB 唯一/外键约束第二道，不改实现）成立；建议无——但登记时可在 TASK-009 台账保留一句「页码区间与 20000 码点规则无 DB 兜底，PT3 用例为唯一防线」，作为 M3/M3b/M4 价值的备忘（可随登记时写入 findings disposition，非文档必改项）。

## 变异检查表（克隆 /tmp/fh-review-slc006-r2，每轮：改源码 → build exit 0 → 单文件 node --test → `git checkout --` 还原；七轮全为 BUILD exit 0，无 BUILD_FAIL 分支；第 7 轮后重建并复跑两文件全绿，终态 git status 干净）

| # | 变异内容 | 期望变红 | 实际（本审查独立重做） | 与入库日志一致性 | 还原后 |
|---|----------|----------|------------------------|------------------|--------|
| M1 | documents.ts 8 处 ` in lower(` → ` in (`（来源一侧不折叠） | AC-601 大小写用例 | 红：search 8/5/3（AC-601、AC-605、AC-104），首条 `标题：{"q":"ct report abc"}` | 逐轮一致（同 3 失败、同首条） | 绿 |
| M1b | documents.ts `lower($13::text) as lq` → `$13::text as lq`（关键词一侧不折叠） | 同上 | 红：search 8/5/3（同 3 用例），首条 `患者称呼（含拉丁大写字母 É）` | 逐轮一致 | 绿 |
| M3 | executor.ts 去页码上限 `p.page <= (src?.pageTo ?? 0)` | PT3「页码越界」 | 红：pagetext 6/5/1，`页码越界：任务失败` | 一致 | 绿 |
| M3b | executor.ts 去页码下限 `p.page >= (src?.pageFrom ?? 1)` | PT3「页码低于引用页段起点」 | 红：pagetext 6/5/1，`页码低于引用页段起点：任务失败` | 一致 | 绿 |
| M4 | executor.ts `[...p.text].length > MAX_PAGE_TEXT_CHARS + 10)` | PT3「超过 20000 码点」 | 红：pagetext 6/5/1，`超过 20000 码点：任务失败` | 一致 | 绿 |
| M5 | executor.ts 删同页唯一检查（seen/k/seen.add 三行 + 声明） | PT3「同页重复」 | 红：pagetext 6/5/1，`超时：任务 … 终态`；日志见 `duplicate key … document_page_texts_pkey` | 一致（超时式 + 同约束） | 绿 |
| M5b | executor.ts `sources.find(…) ?? ({…pageFrom:1,pageTo:1})` + 删 `if (!src) bad.push(…)` | PT3「来源不属于本资料」 | 红：pagetext 6/5/1，`超时：任务 … 终态`；日志见 FK `document_page_texts_document_id_source_file_id_fkey` 冲突 | 一致（超时式 + 同约束） | 绿 |

## 复跑记录

| 步骤 | 命令 | 退出码 | 结果 | 耗时 |
|------|------|--------|------|------|
| npm ci | tests/integration、services/api 各一次（克隆内） | 0/0 | 依赖按 lock 安装 | （未单独计时） |
| build | `npm run build`（services/api） | 0 | 26 operations, source cf2c2e5e570a…；构建后 `git status --short` 为空 | — |
| contract | `npm run test:contract` | 0 | 4/4 | duration_ms 3145.07 |
| integration | `npm run test:integration` | 0 | **69/69**（fail/cancelled/skipped/todo 均 0）；grep -ci fatal = 0 | duration_ms 115064.5（证据申报 117.7s，同机负载差异） |
| 单文件 | `node --test …/slc006-search.test.mjs`、`…/slc006-pagetext.test.mjs`（变异终态还原后） | 0/0 | 8/8、6/6 | 各约 10s |
| 摘要 | `check_specs.py --code-digest TASK-009/001/003/004/010` + SPEC/TASKDEF 实算 | 0 | 五任务同为 1e105241…；SPEC 650cdfa1…、TASKDEF 21d9cda9… 与申报一致 | 秒级 |
| 门禁 | `python3 tools/check_specs.py` @6cca409 | 1 | 恰 6 FAIL（TASK-001/003/004 缺当前代码证据 ×2 ×3，无文件名） | 秒级 |
| 变异 | 7 轮（每轮 build → 单文件 test → 还原） | build 0×7；test 1×7 | 7/7 变红，逐轮与入库日志一致 | 每轮约 1 分钟内 |

## 局限

- 本审查只读主仓；全部构建、测试、变异均在一次性克隆（结束时已删除并记录确认方式）；主仓结束态 `git status --short` 只应出现本报告与本日志两份新产物。
- 集成/契约各复跑一次（一次通过）；同机单 CPU，未做多次重复。变异主代理在暂存副本（/tmp/fh-slc006）上做、本审查在 6cca409 提交树上独立重做（更严格）；入库变异日志的轮次内容（失败用例集、首条断言、M5/M5b 的超时方式）与本次重做逐轮一致，但主代理日志本身的环境声明（「暂存副本与 main 逐字节一致」）属其自述，本审查未复核该副本历史。
- 变异只覆盖 slc006-search 与 slc006-pagetext 两个文件；M1/M1b 的失败波及 AC-605/AC-104 属连带变红（同文件），未逐一分析各连带失败的最小触发断言。
- IR11P-01 的「不改实现」判断基于：变异仍被捕获（无假通过）+ DB 约束对唯一性/归属有兜底；但页码区间与 20000 码点两条规则无 DB 兜底（PT3 用例为唯一防线）——该不对称已写入处置备忘，未构成发现。
- 未覆盖（沿第一轮）：真实 OCR、真实登录（DEC-005）、对象存储、真机/模拟器、多实例部署、并发同键关注与第 50/51 项并发竞态、PostgreSQL lower() 区域设置差异的极端字符行为（IR11I-04 的漏报分支仍无专用断言）。
- 未逐字重验 TASK-001/003/004 台账全部 open info 条目的历史表述（沿袭按 G 表处理）；未复核 Android/设备侧证据（不在本批范围）。
- 证据运行时墙面时间（本审查会话 115.7s）与申报 117.7s 的差异为同机负载差异；契约/集成日志的时刻自洽性以日志内 [pg] 时间与记录 timestamp 交叉核实。
