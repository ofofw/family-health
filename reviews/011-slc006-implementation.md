# SLC-006 服务端实现独立审查（TASK-009 / TASK-010 实现 + 运行证据 + TASK-001/003/004 换绑核证）

- 所审提交：**0caf6c0**（全 SHA `0caf6c0805787fd341edc1e5263f3ada23bfa569`，主仓 HEAD；审查范围实现提交 91f3d7a（全 SHA `91f3d7a71d928e627254ae84ca1643e7bd199196`，`git diff 86d2018..91f3d7a`，**实测 22 个文件**，任务书申报 23 个——偏差见局限）；开始时主仓工作区只有主代理并行的未跟踪目录，本报告全部事实以 git 跟踪内容为准）
- 审查员：claude-sonnet-5-5 via T3 delegate（独立于实现代理）
- 开始时间：2026-12-11T16:12:05+08:00；结束时间：2026-12-11T16:52:00+08:00
- 审查日志：evidence/slc006-implementation-review.log
- 一次性克隆：/tmp/fh-review-slc006（checkout 0caf6c0；含临时 worktree /tmp/fh-wt-91f3d7a）——**已于 2026-12-11T16:48:46+08:00 确认删除**（目录不存在；主仓 `git status --short` 只出现本报告与本日志两份新产物）

## 结论先行

- **TASK-009 `verdict: ready`**（0 阻断；4 项非阻断，其中 2 项为测试钉住缺口/缺陷，1 项文档数字不实）
- **TASK-010 `verdict: ready`**（0 阻断；共享上述非阻断项中的 IR11I-03 与台账沿袭）
- TASK-001 `verdict: rebind_ready`；TASK-003 `verdict: rebind_ready`；TASK-004 `verdict: rebind_ready`
- 阻断项数：**0**；非阻断项数：**4**（IR11I-01 high、IR11I-02 low、IR11I-03 low、IR11I-04 info）
- **IR9R-05 `closed`**（加固落地、机理核实、红/绿独立复现）
- **IR6R2-01 `resolved`**、**IR6R2-03 `resolved`**（决定性夹具 + 本审查变异各自变红）
- 摘要实算（一次性克隆、干净检出）：SPEC `650cdfa116b236fa88104dfa1f1655bde58718f44e452ca4bc8086fbbbea8aed`、TASKDEF `21d9cda9bd14228c21f215298ca446ca32b2adbe3c9e7143144c6205a59db0e8`、五任务 CODE（allowed_paths 均为 services/api/ + tests/integration/）`06193e595fea76de2d5787ad8dd134d26eab93251b84b640474868753646e8a4`——与十份记录绑定值逐字节一致

## 逐项核实

### A. 实现忠于规约（做法—观察—结论）

**做法**：逐文件读 91f3d7a 的实现源码，对照 specs/slices/006-search-and-trends.md、openapi.json（listDocuments 扩展参数与 5 个新操作、SearchQuery/DateFrom/DateTo/IndicatorCursor 等参数定义）、AC-601~615/AC-104/AC-106 原文、DEC-026/027 与阻断决策 DEC-004/010/012；对共享文件与 86d2018 版本做 diff 与「无搜索路径 SQL 等价」比对；`python3 tools/check_specs.py --code-digest` 五任务实算。

**观察（查档搜索 listDocuments）**：
- q 处理：处理器对 q `raw.q.trim() || null`（去首尾空白后为空视为未传，AC-606 用例钉住）；maxLength 120 由契约 schema 校验，AC-606 用 121 个「字」与 121 个 Emoji 各自 422、120 个各自 200 钉住**码点计长**（ajv 的 ucs2length 按码点）✓。
- 匹配：MATCH_SQL 五类来源按 1~5 优先级 `order by m.pri limit 1`——标题 > 患者称呼 > 机构 > 项目名 > 正文 ✓（AC-601 深比较 match 全结构、AC-605 钉住只取最高一处）。患者行 `p.id = d.patient_value and d.patient_status='confirmed'`（当前归属实时 join，AC-104/AC-614 钉住改归属后按新称呼）；机构/项目名只取 confirmed（pending 候选与驳回不参与）✓；正文行 join `document_sources` 且 `t.page between ds.page_from and ds.page_to`——片段只从该资料自己关联的原件及引用页段截取（AC-605 + slc006-pagetext 共享原件用例钉住页段之外绝不出现）✓；正文命中才带 sourceFileId/page，其余来源恒 null ✓。
- 大小写：两侧同用数据库 `lower()`（代码注释声明不依赖进程区域设置）；**但无任何用例钉住**——见 IR11I-02。
- 片段：正文片段 `substr(text, greatest(position-60,1), 200)`——命中词前最多 60 码点、总长 ≤200 码点、原样子串、不插省略号；`start` 为片段内码点偏移；自检 `lower(substr(snippet, start+1, len(q))) = lq`（lower 改变码点长度时偏移漂移即按未命中处理，宁漏报不错报——代码注释已声明，见 IR11I-04）。AC-601/AC-606/PT4 用期望片段独立推算（夹具 `window()` 按规约算法重算，包括 200 码点恰好、start=7、start=0、命中词在末尾片段 66 码点等边界）✓。
- % 与 _：全 SQL 用 `position()` 不用 LIKE，无通配符语义；AC-606 用 `%`/`_`/`100%_合`/引号注入串/反斜杠钉住字面性与无数据库错误 ✓。SQL 全参数化（q 为 $13 占位，日期 7 参占位；关注、指标同）✓。
- 日期：dateFilterSql 按精度展开——日精度整串闭区间比较、月/年精度折算序号并把 dateFrom 非 1 日 /dateTo 非月末日/非年初年末的端点各收缩一位（完整落入语义，AC-602 的 11 组断言钉住月/年/日/未知/单端开区间/保留原精度）✓；未知日期在任一端给定时 `else false` 不命中 ✓；dateFrom>dateTo、非法格式、非真实日历日（2026-02-29 拒、2024-02-29 收）由处理器 isCalendarDate 校验 ✓。
- 游标：filterDigest 并入 q/dateFrom/dateTo（仅带搜索时），游标绑定账号/家庭/页大小/快照上界/全部过滤条件；不带搜索时 digest 与旧版逐字节同构（`...(search ? {...} : {})` 条件展开），SLC-002 行为不变 ✓。AC-606 钉住换关键词/换页大小/加日期/加类型/加患者/加副本开关/篡改/垃圾/换 dateFrom/去日期共 10 种 422 ✓。回收站列表不接受搜索条件（422）✓。快照上界沿用 now() CTE，首屏与后续页一致 ✓。
- 不带搜索：listDocumentsPage 无搜索分支与 86d2018 版本 SQL/参数/排序逐行等价（diff 核对，纯重构为共享 filters/order 串）✓；match 键仅带 q 时返回（日期单筛不带 match，契约可选键，AC-602 断言 `match === undefined`）✓。
- includeDuplicates：折叠过滤在候选集先行（`$8 or not FOLDED_SQL`），副本独立命中且片段只来自副本自己的文件（AC-605 钉住默认不出现/主件不因副本被带出/含副本时恰一次）✓。

**观察（识别正文）**：
- 迁移 v4：document_page_texts 主键 (document_id, source_file_id, page)、外键 (document_id, source_file_id) → document_sources on delete cascade（清除级联清除正文，PT5 用例钉住）、task_id on delete set null ✓。
- 写回：completeTask 在资料行 for update 后核验——不在档（已删/已清除）→ 任务 failed(document_deleted)、识别状态 failed、不写任何候选与正文（AC-104 门控任务用例 + AC-613 清除后写回用例钉住）；提供 pages 时同事务 `delete 全部 → insert`（整体替换，PT1 用例钉住旧词不再可搜、未提供的页不保留）；pages 缺省时原正文不动（PT1 第 4 步钉住）；NUL 字符在写入前剥除（PostgreSQL text 不能含 NUL——实现补丁级语义，端口校验在剥除前按原长度判 20000，不构成放宽）✓。
- 端口校验（executor.ts resultViolations）：pages[].sourceFileId 必须属于本次输入原件、page 必须 ≥pageFrom 且 ≤pageTo、同页唯一、单页 `[...text].length ≤ 20000`（码点）；任一违规 → 整个结果 recognition_unavailable、一行不写（PT3 用例 + AC-608 兜底）。**但 PT3 的四个不合规子用例因测试缺陷实际空转**——见 IR11I-01（本审查 M3 变异证明去掉 pageTo 上限仍全绿）。
- 正文是派生数据：任何 HTTP 操作不原样返回正文（PT4 用例对 detail 与列表响应全文检索片段均不出现、无正文字段），只以搜索 match 片段出现 ✓；权限与原件相同（搜索走家庭资格 + 患者过滤，AC-603/604 钉住）✓；删除/恢复/清除传播（PT5：回收站保留但不参与搜索、恢复后同一片段、清除级联删除）✓。

**观察（指标与关注）**：
- 迁移 v5：indicator_follows 按 (account_id, patient_id, name, coalesce(unit,'')) 唯一（无单位分组用表达式索引），name 1..120、unit null 或 1..40 数据库级 check；resource_idempotency 的 resource_type check 加 'indicator_follow' ✓。
- 分组口径：ELIGIBLE_SQL `d.family_id、d.patient_value（当前归属）、d.status='active'、d.duplicate_of_document_id is null、o.status='confirmed'`——与切片逐项一致（AC-608 钉住待确认/驳回/折叠副本/回收站即时退出；AC-106 钉住人工补录计入、同名不同单位各自分组）✓。
- listIndicators：latest 仅日精度（LATEST_SQL 过滤 precision='day' 且正则约束，order by value desc、id asc limit 1——同日取 id 最小；月/年/未知不顶替，AC-607 用单核细胞（月）/淋巴细胞（年）/白细胞计数（未知日期不顶替）钉住）✓；排序 `name collate "C"、无单位在前、unit collate "C"`（AC-607 断言 8 组分组全序）✓；键集分页游标 v3 绑定账号/家庭/患者/页大小（AC-607 换页大小 422、AC-611 他人/篡改游标 422）✓；无快照上界、后续页实时（AC-614 改归属后乙的旧游标翻到新归乙的分组、甲的旧游标空页）✓。
- getIndicatorResults：name 必传（缺/空串 422 required）、unit 空串 422、未传 unit 表示无单位分组（AC-612 钉住不与带单位混同）✓；不翻页取 1001 行判截断、截去最早一端（同日 id 较大者优先、未知日期最先截去）、正序输出、truncated=true（AC-615 用 1200 个互不相同起始日 + 同日追加 + 两条未知日期按 id 序列精确断言保留集 dated.slice(201)——IR6R2-01 的决定性夹具，M9 变异变红）✓；plottable = 日精度 ∧ `^-?\d+(\.\d+)?$`，numericValue 原样（「<5」/「+5」/「1e3」/「5-10」/「 5」均不可画、负小数原样——AC-608 钉住，M8 变异变红）✓；source 仅在观察值页码被恰一份原件覆盖时给出（聚合写法 `case count(*) when 1 then (array_agg(...))[1] end`，多份原件覆盖同一页不猜来源也不 503——AC-607 用追加第二份原件的断言钉住，即实现代理申报的缺陷修复点，修复属实且被钉住）✓；分组不存在 404 与无结果患者同构（AC-612）✓。
- 关注：requirePatient（家庭资格 + 患者可见性统一 404）**在幂等 claim 之前**（资格先于重放，INV-008；M12 变异变红、AC-611 钉住）✓；followIndicator 需要 Idempotency-Key，同键重放返回首次结果（AC-609 钉住 201/Idempotency-Replayed:true/响应体相同）✓；重复关注 409 STATE_CONFLICT（on conflict do nothing → duplicate）✓；资格分组检查：项目名不存在 → name invalid、项目名存在但单位不符 → unit invalid（AC-612）✓；每患者每账号上限 50——**事务级咨询锁** `pg_advisory_xact_lock(hashtextextended('follow:账号:患者'))` 串行化上限检查，计数不带家庭过滤（患者唯一属家，等价按账号计）✓（M10 变异变红）；取消后同键重放 404 不重建——unfollow 调 tombstoneIdempotencyFor 墓碑化幂等键并删链接（M11 变异变红；AC-609 钉住取消后重放 404、换新键可再关注）✓；取消腾名额（AC-612）✓；listFollows/unfollow 只作用于调用账号（他人关注项 ID 404 且 notFoundShape 同构，AC-609/611）✓；列表 createdAt 升序（AC-612 排序断言）✓；latest 查询时实时计算（AC-610 删除后 latest=null 且响应全文不残留旧值/原文、恢复后重现）✓；取消不带 expectedVersion（契约 DELETE 无体，符合切片）✓。
- 409 家族：仅 followIndicator 出现 IDEMPOTENCY_CONFLICT（claimIdempotency 指纹不符）/IDEMPOTENCY_IN_PROGRESS（lock_timeout 3s）/STATE_CONFLICT，均不写入 ✓（共享层沿 SLC-002 既有机制）。

**观察（横切）**：
- 家庭隔离与统一 404：五个新操作全部先 requireMembership/requirePatient（404 与对象不存在同构，AC-603/604/611 用 notFoundShape 断言 code/message/requestId 三键）；患者 ID 不随他家庭泄露 ✓。
- 错误体与契约一致：集成夹具对**每个响应**做契约级断言（状态码、JSON body schema、必备响应头），422 逐字段 violations、requestId 由框架注入——slc006-* 全部用例在该夹具下运行 ✓。
- 日志不泄露正文：处理器与执行器日志不含正文内容（FH_LOG 复查仅请求行与违规键名）；搜索响应含片段属契约行为 ✓。
- 契约生成物：`npm run build` 重新生成后 git status 干净、contract.test.mjs 第 1 项断言逐字节一致（本审查复跑 + 0caf6c0 证据运行均如此），26 操作、sourceSha256 cf2c2e5e… ✓——只能由 scripts/gen-contract.mjs 生成的约束成立。
- 未发现实现凭空发明的语义，也未发现偷偷放宽：唯一的行为补丁（NUL 剥除、lower() 自检宁漏报）都有注释声明且不触及验收断言。

**结论**：实现与切片、契约、AC 条文、DEC-026/027 逐条吻合；TASK-009 与 TASK-010 的规约面无违背。两处测试钉住缺口（IR11I-01、IR11I-02）不改变实现本身的正确性。

### B. 测试可信度（做法—观察—结论）

**做法**：通读五个 slc006 测试文件与共用夹具（共 25 用例），逐条核对断言与验收场景原文的对应；对每条断言判断期望值是独立推算还是照实现抄；10 组变异检查（见变异检查表）。

**观察**：
- 期望独立推算的证据：片段期望由夹具 `window()` 按切片规则重算而非读取实现输出；截断用例先按夹具内排序（startOf/byId）推 `dated.slice(201)` 再与服务端比对；AC-609/610/611 的 latest 期望由用例自构常量；AC-601 的五类来源命中集由 given 布局推得。实现代理自述「若干期望是测试自己写错后按验收场景校正……没有为迁就实现而放宽」——**独立判断：成立**（未发现任何为迁就实现而削弱的断言；`cases.entries()` 的解构缺陷是实现代理未察觉的测试笔误，不是放宽，见 IR11I-01）。
- 反例走到反例路径：422 类用例同时断言 VALIDATION_FAILED + violations 深比较 + 「不返回数据」；404 类用 notFoundShape 断言三键同构；AC-611 的撤销后重放断言 `idempotency-replayed` 头不存在（不标重放）——这些断言在 M2/M6/M10/M11/M12 变异下全部真实变红。
- 测试缺口（不涉 AC 断言本身）：IR11I-01（四条不合规正文规则空转）、IR11I-02（大小写不敏感无断言）。
- 既有 43 项断言逐字未变：slc001/slc002/slc002-review 三文件 86d2018→0caf6c0 空 diff，静态计数 15+12+16=43，复跑全部通过 ✓。

**结论**：测试整体可信；25 个 slc006 用例中 24 个真实钉住其声明覆盖的规约面，PT3 的四个子用例空转（IR11I-01，high，非阻断）。

### C. IR9R-05 是否真正关闭（做法—观察—结论）

**做法**：读 pg-pool 3.14.0 源码核实机理；读 harness.mjs 修复；读两份留存日志；在克隆里用「Terminate 写入推迟 300ms」探针 + 旧收尾复做红/绿实验（临时补丁，不入库，每轮还原）。

**观察**：
- 机理属实：`end()` 置 ending 后 `_pulseQueue()` 的 ending 分支**同步**清空 `_clients` 并在空时调 `_endCallback()`——end 的回调早于 `client.end()` 真实关闭；`_remove()` 同步移除后才异步调 `client.end(callback)`；空闲连接出错时 `makeIdleListener` 调 `pool.emit('error', err, client)`，无监听者即未捕获异常 ✓。
- 修复正确：`pool.on('error')` 运行期间 `if (!stopping) throw err`——真实错误照旧响亮失败（监听器内抛出与无监听者的未捕获异常等效）；仅收尾阶段降为 stderr 记录；`stopping` 在 stop() 首行置位；控制连接用 `pg_backend_pid()` 排除自身、`backend_type='client backend'` 且按 current_database() 计数（不把别的库算进来）、5s 超时如实记录 stderr 后照常关库（不挂死）、控制连接在 pg.stop() 前先行 `control.end()`（自身 Terminate 不与关库竞态）✓。未发现新的挂死或假通过路径。
- 红/绿日志与症状相符：red log 有 FATAL 57P01（terminating connection due to administrator command）×2、`✖ …/slc006-propagation.test.mjs` 文件级失败、pass 2 / fail 1、无 AssertionError；green log tests 2 / pass 2 ✓。
- **独立复现**：旧收尾 + 探针（推迟 Terminate 写入）3/3 运行 exit 1（每次 pass 2 / fail 1、日志含 FATAL、无断言失败）；新修复 + 同一探针 3/3 exit 0；新修复无探针 exit 0 ✓。（首轮弱探针——只推迟回调解析而非写入——3/3 未触发，已作废重做；这同时说明该竞态对时序敏感，留存日志只存一对红/绿、实现代理申报的「3/3」轮次计数无法从入库工件独立复核——机理与方向已由本审查完整复现，见局限。）

**结论**：IR9R-05 **closed**。

### D. TASK-001/003/004 换绑核证（做法—观察—结论）

**做法**：`git diff 86d2018..0caf6c0` 限定共享文件逐一审读行为面；三份既有测试文件字节比对；克隆完整复跑；十份记录字段核对；门禁 6 FAIL 归因核对（三份审查记录绑 fd438e97…）。

**观察**：
- 共享文件行为面：cursor.ts（v2 的 upperBound 校验移入 v2 分支——listPatients 的 v1 游标签发时恒带 upperBound 且 cursorOk 仍要求 `Date.parse(c.upperBound)` 有效，无放宽；新增 v3 不触碰 v1/v2）；db/documents.ts（无搜索分支 SQL/参数逐行等价、match 可选键、search 参数默认 null）；db/recognition.ts（completeTask pages 分支仅在 pages !== undefined 时执行——缺省行为不变）；db/repository.ts（新增 tombstoneIdempotencyFor 与 resource_type 'indicator_follow'，纯追加）；http/app.ts（注册 indicatorRoutes，追加）；http/documents.ts（新增 q/dateFrom/dateTo 参数处理、日历校验、search+deleted 422、violations 去重——对不带新参数的旧调用零影响；去重只合并同 field#reason 重复项，slc002 既有断言全数通过）；executor/port/standin（pages 追加，缺省路径不变）；harness.mjs/package.json/README 为测试与文档。**无一处改变 SLC-001/SLC-002 已验收行为** ✓。
- slc001.test.mjs / slc002.test.mjs / slc002-review.test.mjs：86d2018→0caf6c0 **空 diff，逐字未变** ✓；contract.test.mjs 亦未变。
- 43 项既有用例全部通过：复跑 68/68（fail 0、skip 0）中 15+12+16=43 项属三份既有文件 ✓。
- 六份运行记录重绑：键序未变、cases 未动、note 旧句逐字保留仅末尾追加、变化仅 spec_digest/code_digest/command/timestamp/environment/note；五份 integration.log 五份 contract.log 各自 md5 相同（同一次运行）；timestamp 与日志时刻自洽；摘要实算一致 ✓。
- 三份审查记录（review-13/6/5）仍绑 fd438e97…——即申报的 6 FAIL 中间态，待主代理换绑登记，不属本批证据作废。

**结论**：TASK-001 `rebind_ready`、TASK-003 `rebind_ready`、TASK-004 `rebind_ready`——重绑触发因子（SLC-006 实现 + IR6R2-03 测试补充）未触碰三任务的 AC、定义字段与行为面，运行证据真实新鲜可复现。

### E. 证据与文档完整性（做法—观察—结论）

**做法**：克隆上 `npm ci`（tests/integration 与 services/api，各 exit 0）→ `npm run build`（exit 0；构建后 `git status --short` 为空）→ `npm run test:contract`（4/4，exit 0，5.6s）→ `npm run test:integration`（68/68，exit 0，160.6s——证据申报 127.9s，同机负载差异；grep -ci fatal=0）。单 CPU，全程未并行任何两个 node/npm 进程。逐字段核对十份记录 JSON 与日志；文档（changes/010 §10、evidence/README 末段、services/api/README 覆盖映射、提交信息）逐句比对。

**观察**：
- 用例数：契约 4/4 ✓；集成 68/68 ✓；单文件计数 slc006-search 7 / pagetext 6 / indicators 6 / follows 4 / propagation 2（各单文件运行核对）+ slc001 15 / slc002 12 / slc002-review 16（静态计数 + CHG-009 时代 43 拆分互证）。**申报的 slc001 14 + slc002 11 + slc002-review 18（changes/010 §10、evidence/README）与 note 的 14/11/15 不实**——见 IR11I-03（总数 68 与时长 127.9s 本身属实）。
- 字段逐项：command、environment（Linux x86_64/1 CPU/Node v24.22.3/PG 19.0 embedded/干净检出 /tmp/fh-clean @ 094d77b/依赖锁定/无真实认证无真机）、timestamp（带 +08:00 时区，契约 16:03:30 与集成 16:05:39 与日志内 PG 时刻 16:05:34 自洽）、exit_code 0、output_path 均存在、cases 与 tasks.json 定义一致、code_digest/spec_digest 与实算一致 ✓。note 事实性数字核对：68/68 ✓、约 128 秒 ✓（127.9s）、契约 4/4 ✓、26 操作 ✓、sourceSha256 cf2c2e5e… ✓、提交号 91f3d7a/094d77b ✓、五文件用例数（7/6/6/4/2）✓、AC 覆盖声明与测试文件逐条相符 ✓、IR6R2-01/03 覆盖声明与用例及本审查变异相符 ✓、缺陷修复描述与 AC-607 多原件断言相符 ✓（「修复前 503」为历史陈述，机理成立无法重放）；**「slc002-review 15 项」不实（实为 16）**、note 内 14+11+15+25=65 与总数 68 自相矛盾。
- 留存佐证日志三份均支持其声明（见 C 节；slc006-ir6r2-03-mutation-red.log 的 AC-611 AssertionError「POST …/follows → 201 … 撤销后同键重放」与本审查 M12 重做结果一致）。
- 文档：services/api/README.md 覆盖映射（search→AC-601~606+AC-104、indicators→AC-607/608/615+AC-106、follows→AC-609~612、propagation→AC-613/614、夹具收尾说明）与事实一致 ✓；changes/010 §10 除用例拆分数字（IR11I-03）外逐句属实 ✓；evidence/README.md 末段同 ✓。

**结论**：运行证据真实、新鲜、可复现；四份新记录可登记；重绑六份记录字段完备。文档一处数字不实（IR11I-03，low）随登记更正。

### F. 遗留台账

| 项 | 本批之后状态 | 依据 |
|----|--------------|------|
| IR9R-05 | **closed** | 加固落地（harness.mjs）+ pg-pool 源码机理核实 + 独立红/绿复现（C 节） |
| IR6R2-01 | **resolved** | AC-615 截断夹具使两个取舍子分支成为决定性分支；M9 变异变红 |
| IR6R2-03 | **resolved** | AC-611 撤销后同键重放 404 用例（094d77b 补）；M12 变异变红且与留存日志一致 |
| IR6R2-02 | open（info） | 文档申报精度项（slice :33 游标句未申报修订）；round2 报告与 changes/010 §8 已说明，本批无新信息 |
| IR10R-01~04 | resolved（登记时按最小修法更正，未经审查员复核——本轮抽查全部属实） | 001-slice-readiness 用 getPatient（残留 1 处 getFamily 为发现描述自身）、002-slice-readiness「17 个」、contract note 新句、§9 链含 5d5f045 |
| IR10A-01 | open（info） | 门禁对 done 任务重复报 FAIL 且不带文件名——0caf6c0 上 6 FAIL 的成对形态再次证实；留待下次触碰 tools/ |
| IR10A-02/03 | resolved（登记时更正，本轮抽查属实） | 两份 device note 无句首空格；三份集成记录 CHG-010 段均为「代码摘要范围内零改动」（CHG-009 时代旧句作历史记录保留） |
| TASK-001/003/004 台账 open 条目（IR2-02、IR4-04、IR5-04、IR7I-03、IR9I-01、IR3-03、IR3T-02、IR3T-04、IR3-05、IR3-08、IR4-02、IR4-05、IR11I-01(旧) 等） | **原样沿袭** | 本批未触碰其涉及的行为面/文档面；换绑时新审查记录（review-14/7/6）应逐字带入旧 findings，不由本轮改变状态 |

## 发现清单

| ID | severity | blocking | status | 位置 | 问题 |
|----|----------|----------|--------|------|------|
| IR11I-01 | high | 否 | open | tests/integration/slc006-pagetext.test.mjs:117 | 「不合规正文」用例 `for (const [name, plan] of cases.entries())` 解构错误：entries() 产出 [index, value]，name 得到序号、plan 得到整个 ['页码越界', fn] 数组并被 ScriptedPort 原样当作识别结果返回 → resultViolations 在 `result.fields.patient` 抛 TypeError → 走崩溃→recognition_unavailable 路径。四个子用例（页码越界/同页重复/超过 20000 码点/来源异源）**均未行使目标校验规则**；M3（去掉 pageTo 上限）6/6 全绿证明。四条规则的实现存在且正确（代码审读核实），但 task-009-integration note、evidence/README、changes/010 §10 声称这些规则被「钉住」与事实不符。恰 20000 码点的**接受侧**用例（同文件边界步）是真实行使的 |
| IR11I-02 | low | 否 | open | tests/integration/slc006-search.test.mjs（缺断言） | 切片「按字面子串、**不区分字母大小写**匹配」（DEC-027(1)、openapi SearchQuery description）无用例钉住——全部查询与存储文本同大小写。M1（去 lower()，SQL 完好）7/7 全绿 |
| IR11I-03 | low | 否 | open | changes/010-search-and-trends-spec.md §10、evidence/README.md 末段、evidence/task-009-integration.json note | 运行证据用例拆分数字不实：文档写「slc001 14 + slc002 11 + slc002-review 18」，note 写「slc001 14 项、slc002 11 项、slc002-review 15 项」（14+11+15+25=65≠68 自相矛盾）；实测 slc001 15 + slc002 12 + slc002-review 16（+slc006-* 25 = 68）。总数 68/68、127.9s、日志无 FATAL、摘要值均属实。提交信息不可改，沿 IR10R-03 先例以审查记录留痕 |
| IR11I-04 | info | 否 | open | services/api/src/db/documents.ts:611-614（MATCH_SQL 注释已声明） | lower() 两侧比较在「小写化改变码点长度」的极端字符（如 İ）下偏移漂移 → 按未命中处理（宁漏报不错报）。实现有意取舍且有注释；建议下次触碰规约/实现时在 AC-601 名下补一条边界说明或断言，使取舍入档 |

**逐条详情（最小修法）**：

- **IR11I-01**（high，非阻断）：`for (const [name, plan] of cases.entries())` 改为 `for (const [name, plan] of cases)`（一行）；修后补跑本报告 M3/M4/M5 同型变异确认变红。注意：改 tests/integration 会变五任务共同代码摘要 → 六份运行证据与三份审查记录需随之重取/换绑。四条规则非 AC 级要求（AC-601~606/613/614/104 不含），且「适配器输出形状不合规 → recognition_unavailable 一行不写」这一可观察契约行为本身仍被（以崩溃路径）钉住，故不阻断本轮 ready，按 IR3T-04/IR4T-01 先例留到下次触碰 tests/integration 的批次。
- **IR11I-02**（low）：在 AC-601 或 AC-606 名下补一条大小写错位命中断言（如标题「ABC 报告」以 q='abc' 命中，match.start 按原文偏移）；同样随下次触碰测试批次。
- **IR11I-03**（low）：主代理登记时更正两处文档与 task-009-integration.json note 的拆分为 15+12+16+25；本报告与操作日志已留存实测依据。
- **IR11I-04**（info）：接受为已声明的工程取舍；无需立即动作。

## 变异检查表（克隆 /tmp/fh-review-slc006，每轮 build exit 0 → 单文件 node --test → 还原 → 重建，终态 git status 干净）

| # | 变异内容 | 期望变红 | 实际 | 还原后 |
|---|----------|----------|------|--------|
| M1 | MATCH_SQL 去掉全部 lower()（大小写敏感匹配，SQL 语法完好） | 「不区分字母大小写」（无对应用例） | **绿 7/7** → 证 IR11I-02 | 复跑基线绿 |
| M2 | 游标 filterDigest 去掉 q/dateFrom/dateTo | AC-606（换条件/换 dateFrom/去日期复用旧游标） | 红 ✓（pass 6 / fail 1） | 绿 |
| M3 | executor pages 页码上限（≤pageTo）检查去掉 | PT3「页码越界」 | **绿 6/6** → 证 IR11I-01（entries() 遮蔽） | 绿 |
| M6 | 搜索条件与 status=deleted 并用不再 422 | AC-606（3 条 422 断言） | 红 ✓（pass 6 / fail 1） | 绿 |
| M7 | LATEST_SQL 放开到任意日期精度 | AC-607、AC-106（月/年不顶替） | 红 ✓（pass 4 / fail 2） | 绿 |
| M8 | numericValueOf 恒等返回（plottable 接受任意值） | AC-608（「<5」「+5」「1e3」「 5」不可画） | 红 ✓（pass 5 / fail 1） | 绿 |
| M9 | listGroupResults 截断排序反转（保留最旧） | AC-615 截断（dated.slice(201) 精确断言） | 红 ✓（pass 5 / fail 1） | 绿 |
| M10 | 50 项关注上限检查失效 | AC-612（第 51 项 422） | 红 ✓（pass 3 / fail 1） | 绿 |
| M11 | unfollow 去掉幂等键墓碑化 | AC-609（取消后同键重放 404） | 红 ✓（pass 3 / fail 1） | 绿 |
| M12 | requirePatient 挪到重放判断之后（资格后于重放） | AC-611（撤销后同键重放 404） | 红 ✓（撤销后重放得 201，与留存变异日志一致） | 绿 |
| C-1 | IR9R-05 探针：旧收尾 + Client.end 推迟 300ms（写入级） | 文件级失败 + FATAL 57P01 | 红 ✓ 3/3（每次 pass 2 / fail 1，无断言失败） | （新收尾）绿 3/3 |
| C-2 | （M4 20000 码点上限、M5 同页唯一两轮省略） | 同 M3 | 由 M3 证明整个循环空转，遮蔽相同 | — |

## 复跑记录

| 步骤 | 命令 | 退出码 | 结果 | 耗时 |
|------|------|--------|------|------|
| npm ci | tests/integration 与 services/api 各一次 | 0/0 | 依赖按 lock 安装 | （后台，未单独计时） |
| build | `npm run build`（services/api） | 0 | 26 operations, source cf2c2e5e…；构建后 git status 干净（生成物可重现） | — |
| contract | `npm run test:contract` | 0 | 4/4 | 5.6s |
| integration | `npm run test:integration` | 0 | **68/68**（fail/cancelled/skipped/todo 均 0）；grep -ci fatal = 0 | 160.6s（证据申报 127.9s，同机差异） |
| 摘要 | `check_specs.py --code-digest TASK-001/003/004/009/010` + spec/task_definitions/code 三算 | 0 | 全部与申报一致 | 秒级 |
| 门禁 | `python3 tools/check_specs.py` @0caf6c0；@91f3d7a（临时 worktree） | 1/1 | 6 FAIL（缺当前代码证据 ×2 ×3 任务）/ 18 FAIL | 秒级 |

## 局限

- 本审查只读主仓；全部构建、测试、变异、复现均在一次性克隆（结束时已删除）；主仓结束态 `git status --short` 只应出现本报告与本日志两份新产物。
- 复跑各一次（契约 + 集成 68/68 一次通过）；未做多次重复以估计 IR9R-05 竞态自然触发概率——该竞态已由修复加探针在两个方向上完整复现（红 3/3、绿 3/3），但实现代理申报的「修复前 3/3、修复后 3/3」轮次计数只有一对红/绿日志入库，无法从工件独立复核轮数；留存红/绿实验在其合入前的暂存副本上做，本审查复现在 0caf6c0 提交树上做（更严格）。
- 变异 12 轮中 M4（20000 码点）/M5（同页唯一）省略：M3 已证明 PT3 的整个循环因 entries() 缺陷空转，同一遮蔽适用于全部四个子用例；修复 IR11I-01 后应补跑这三条变异确认变红。
- 未覆盖：真实 OCR（识别质量）、真实登录（DEC-005）、对象存储、真机/模拟器、多实例部署（执行器单进程假设，README 已标）、并发同键关注与第 50/51 项并发竞态（咨询锁为代码审读 + 规约比对，无并发压测）、PostgreSQL lower() 区域设置差异的极端字符行为（IR11I-04 的漏报分支无专用断言）。
- 任务书与仓库的两处偏差：实现提交 diff 实测 **22 个文件**（任务书写 23）；`specs/invariants.json` 不存在，SLC-006 引用的 INV-001/004/007/008（及 AC-605 的 INV-009）位于 specs/requirements.json——均已按仓库实况审查。
- 集成运行在本审查会话中为 160.6s，慢于证据申报的 127.9s（duration_ms 127906.588604，来自证据日志本身）；同机单 CPU 负载差异，不影响结论。
- 未逐字重验 TASK-001/003/004 台账全部 open info 条目的历史表述（沿袭声明按上表处理）；未复核 Android/设备侧证据（不在本批范围）。
