# TASK-003 实现独立审查 · 第五轮（增量：CHG-009 规约批次 04d3f1a + 证据重绑 027aed0 + 勘误 7e7c8b2 + 就绪复核收口 4a977ce；代码零改动的重绑审查）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-07 |
| HEAD | 4a977ce（4a977cec09e283e6764eebe8c2248d4f69108d3a）；受跟踪文件无改动；本轮增量 = `git diff 439bc8f 4a977ce`（含 cff7ebc/a34c44c 收口、c04e267…add092d TASK-005/006 Android、04d3f1a/027aed0/7e7c8b2/4a977ce CHG-009 四提交）；**本轮 TASK-003 范围内代码零改动** |
| SPEC_SHA256 | f5766001ea16688e6f5de8c7c8ca0fc8ce4a3c0a8e21581f4b2065c5c57c428b（实算一致；上轮 23993a92…；勘误前中间值 67d10e42… 只出现在 history） |
| TASK_DEFINITIONS_SHA256 | 9ef68f118c2c4dd78b9249436453457e8be26980e30dc8d318ab51f537985d51（实算一致；TASK-003 八个定义字段逐字段 SAME——TASKDEF 变化只来自 TASK-007/008，程序化比对证实） |
| TASK-003 CODE | 0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9（与 TASK-001/004 同值，实算一致；`git diff ff807f2 4a977ce -- services/api tests/integration` 为空） |
| 本轮问题 | 规约摘要换绑（设备验收口径批次）后：① 声明 1/2 逐项核实；② 规约变化是否使既有结论失效；③ 重跑证据是否成立，集成测试首跑失败（42/43）的处理是重点。 |
| 命令与输出 | 全文见 [evidence/task-004-review-4.log](../evidence/task-004-review-4.log)（与 TASK-001 第十二轮、TASK-004 第四轮共用） |
| 结论 | **verdict: TASK-003 = ready**（0 阻断 / 1 新增 info IR3-09；规约变化不触及本任务义务与证据口径，重绑运行证据真实且经本机独立复跑一致，首跑失败为夹具收尾竞态的响亮假失败） |

## A. 范围核对（声明 1、2 逐项）—— 通过

- **代码零改动属实**：`git diff 439bc8f 4a977ce --stat -- services/api tests/integration` 为空；对 ff807f2 同路径亦为空；三任务 CODE 摘要干净检出实算均为 0ffddea6…（worktree /tmp/rev-c9a，用后已删）。
- **生成物逐字节新鲜**：/tmp/fh-clean（@ 04d3f1a）build + 契约 + 集成全绿后 `git status --short` 为空；openapi.json 不在 specs 的 6 文件 diff 中。
- **规约变化恰为 6 文件**：acceptance.json 仅 AC-401 的 given 与 AC-403/404 的 title/given/when/then（fh-api29、只跑 normal、来源标注加「启动命令」——加严非放宽）；decisions.json 为 DEC-011/020/022 追加修订 + 新增 DEC-023/024/025；切片 001/002 仅首尾段；workflow.md 仅证据层次段设备口径；tasks.json 为 TASK-007/008 与六个已完成任务的 note。
- **三任务定义与验收文本零变化（程序化比对）**：TASK-003 的 8 个定义字段逐字段 SAME；7 条 cases（AC-101/107/108/113/114/117/118）验收文本零变化。TASKDEF 只哈希 8 个定义字段（check_specs.py `TASK_DEFINITION_FIELDS` 实读），TASK-002/005/006 的 status/evidence/note 记账变化不入摘要，「TASKDEF 变化只来自 TASK-007/008」精确成立。
- AC-401/403/404 均 slice=SLC-005、不在任何已完成任务的 cases 里；SLC-002 十七个操作的规约语义段（切片 002 中段）零变化——本轮 diff 实查只有首尾两段被改。

## B. 规约变化影响评估 —— 不触及本任务的义务与证据口径

- 设备批次（AC-401/403/404、DEC-011/020/022 修订、DEC-023~025）不改变 TASK-003 的 cases（操作 1~10 的收纳与资料管理）、required_evidence（contract + integration + independent_review）、allowed_paths 与证据层次；AC-107/108/113/114/117/118 与上传会话状态机的规约语义零变化。
- **environment 表述仍然属实**：六份记录写「本机干净检出 /tmp/fh-clean @ 04d3f1a」——本机不是 DEC-020/023 所指的用户 VPS/构建服务器，「一次只跑一个 Gradle / 一个模拟器」的互斥知会只约束那台共享机；本审查在同一检出独立复跑成立，表述为真。
- **声明 5 评估：理由成立。** IR3-08（=IR11I-01/IR4-05，切片 002「对象」澄清句广读覆盖会话级键的措辞张力）是语义措辞收紧，与 CHG-009 的用户授权触发事项（三条设备决定）无关；切片 002「观察值与版本」段实查未被本批触碰。并入会扩大批次范围偏离授权、并使本已多换绑一次的摘要再变一次；三条 info 级、按上下文读无矛盾，排期到下一批（SLC-003~006 细化）相称。建议下一批 change 记录显式列入处置。
- 未发现本该并入或本该重跑却未做的事项。

## C. 回归结果 —— 一致

/tmp/fh-clean（@ 04d3f1a，干净）：build exit 0、契约 **4/4**、集成 **43/43**（slc001 15 + slc002 12 + slc002-review 16），跑后 `git status --short` 为空。逐用例标题与 `evidence/task-003-contract.log`、`task-003-integration.log` 完全一致（43/43 identical）。slc002 12 个用例（11 既有 + ff807f2 新增「deleteDocument 带 application/json 空体照常受理」）逐条全绿——AC-107 原件可靠保存、AC-108 字节不符不落库、AC-113 改归属、AC-114 删除/恢复/清除、AC-117 共同可见、AC-118 跨家庭隔离全部通过。另加 2 次全量复跑均 43/43。

## D. 首跑失败的独立判断 —— 假失败（夹具收尾竞态），以复跑 43/43 重绑成立

（逐环源码核实全文见共用日志第 5 节；与本任务的关系：AC-103 属 TASK-004 的 cases，失败点在 slc002-review 文件，但夹具与关库机制是三任务共享范围，故在此同样独立核实）

1. **不是断言失败**：attempt1 日志（与主代理 /tmp 原件逐字节一致）真实记录 42/43；唯一失败 AC-103（slc002-review.test.mjs:426），报错 FATAL 57P01「terminating connection due to administrator command」经 pg-protocol 栈，日志无任何断言失败输出；失败发生在该用例自身 finally 的 `h2.stop()` 收尾中（其 postgres 实例 21:50:30.403 收 fast shutdown request，✖ 紧随 FATAL）。「用例本体是否全部通过无法从日志确认」的备注如实且保守；本任务相关的 slc002 12 用例在首跑中全部通过（✔），不受影响。
2. **因果链逐环为真**：harness stop() 顺序 app.close→pool.end→pg.stop；pg-pool 3.14.0 end() 同步清空 _clients 即回调（连接未真正关闭即返回）；embedded-postgres stop() 发 SIGINT（fast shutdown）；夹具 Pool 无 error 监听 → idle 连接的 57P01 经 pool.emit('error') 成为未捕获异常 → node:test 记到当时活跃用例。时序闭合。
3. **不会造成假 PASS**：SIGINT 只源于用例自身被 await 的 finally 收尾；`--test-concurrency=1` 下用例不重叠，用例进行中 postgres 不可能死亡，「连接被杀的失败恰好落进期望错误分支」无发生路径；异常只会把用例标红（exit 1 响亮），不产生假证据。slc002 的期望错误响应用例（413/422/409/503 等）在复跑与本审查复跑中逐条通过，断言未被顶替。
4. **重绑成立**；note 机制陈述与代码逐环相符、不可证处留保守余地。一处信号链措辞精度记 **IR3-09**（info，与 TASK-001 IR12I-01 / TASK-004 IR4-06 同源）：后端实收 SIGTERM（postmaster 收 SIGINT 后发出），note 写成后端「收到 SIGINT」。
5. **加固延后可接受**：只产生响亮假失败；改 tests/integration 会变三任务代码摘要并再次作废全部证据，本批不做代价相称；TASK-007/008 的 device 证据走 VPS 上 Android 运行器不经此夹具。最小加固：`pool.on('error')` 兜底 + pool.end() 后等连接真正关闭（等 `remove` 事件计数或有界宽限）再 pg.stop()，带变红→复绿证明。复现率 14 次运行 1 次。

## E. 证据核对 —— 通过

- 六份重绑记录逐字段核对：spec_digest=f5766001…、code_digest=0ffddea6…、exit_code=0、output_path 相符、cases（integration = AC-101/107/108/113/114/117/118 七项）与任务定义一致、无设备层夹带。
- 三任务集成/契约日志逐字节相同（同一次运行）；绑定集成日志 = 主代理复跑控制台日志（run2 43/43，逐字节）；与 CHG-008 时期日志（`git show 027aed0^:…`）逐用例标题一致（43=43、differing=NONE），差异仅时间戳/进程号/端口/临时目录/耗时/[pg] 前缀噪声。
- 换绑链：027aed0→7e7c8b2 仅 spec_digest（67d10e42…→f5766001…）；7e7c8b2→4a977ce 九份运行证据逐文件仅 note 变化（程序化比对）；勘误提交对 decisions.json 纯文字（日期 + 原话），语义零变化——运行 @ 04d3f1a 的证据绑到勘误后摘要成立。
- timestamp=22:05:28+08:00 为记录写入时刻（六份同秒 = 三份 .log mtime）；运行时刻在日志内 pg 时间戳（21:49~21:51 首跑链 / 22:03~22:04 复跑）；无把写入时间说成运行时间的表述。绑定契约日志来自首跑链、绑定集成日志来自复跑，note 如实分别陈述。
- attempt1 失败日志如实归档；environment 如实「本机干净检出」；cases 只声明服务端验收，无冒充。

## F. 门禁与检查器自测 —— 预期中间态，副本模拟归零

- check_specs.py：12 FAIL，仅「证据规约快照过期」×2 × TASK-001~006（六份审查记录绑旧摘要），与任务书预期一致。
- unittest：36 项 1 失败（test_baseline）；副本实验（六份审查记录换绑 f5766001…）→ check_specs 0 FAIL + 36/36 OK——换绑即归零，收口动作充分；副本已删除。

## G. 累计 findings（上轮 12 条逐条状态 + 新增 1 条）

| id | severity | blocking | status | title | detail | recommendation | review_rounds |
|---|---|---|---|---|---|---|---|
| IR3-01 | medium | 否 | resolved（维持） | 畸形 URL 绕过统一错误处理 | frameworkErrors 修复体与 AC-010 断言在位，本轮回归通过 | 无 | 2~5 |
| IR3-02 | low | 否 | resolved（维持） | completeUpload 的 verifying 状态不可达 | 规约已注明保留态（CHG-007 澄清），代码零改动 | 无 | 2~5 |
| IR3-03 | info | 否 | open（维持） | 并发竞态下已 commit 的存储对象成为孤儿（GC 接口预留未启用） | 代码零改动，本轮无相关变化 | 待 GC 巡检启用时处置 | 2~5 |
| IR3-04 | info | 否 | resolved（维持） | restoreDocument 重放按「存在即可重放」读法 | 与 SLC-001 重放语义一致，代码零改动 | 无 | 3~5 |
| IR3T-01 | low | 否 | resolved（维持） | completeUpload 重放遇已删除/已清除 404 无用例 | slc002 钉住用例在位（CHG-007 补），本轮全绿 | 无 | 3~5 |
| IR3T-02 | info | 否 | open（维持） | 幂等冲突/并发与游标互斥仅由共享机制覆盖，无直接用例 | 共享机制有 SLC-001 证据，代码零改动 | 维持 | 4,5 |
| IR3T-03 | info | 否 | resolved（维持） | slc002:610 注释「乙的幂等键」实为新键（仅注释误导） | 代码零改动 | 无 | 3~5 |
| IR3-05 | info | 否 | open（维持） | 框架错误日志含攻击者可控路径文本 | app.ts 零改动仍在；仅入日志不进响应（有断言） | 与 TASK-001 共享层台账一并处置 | 2~5 |
| IR3-06 | info | 否 | resolved（维持） | 重绑证据 environment 字段重复句 | 现行记录 environment 已清理（本轮逐字段核对确认） | 无 | 2~5 |
| IR3T-04 | info | 否 | open（维持） | AC-010 直连注入块未覆盖 requestId 头两项 harness 检查 | 代码零改动，结构性保证不变 | 与共享层台账一并处置 | 4,5 |
| IR3-07 | info | 否 | resolved（维持） | 解析器统一改变操作 1~10 契约外角落行为 | 钉住用例在位（slc002 空体用例）且本轮全绿 | 无 | 4,5 |
| IR3-08 | info | 否 | open（维持） | 切片 002「对象」澄清句广读与会话级键钉住行为的措辞张力（=IR11I-01/IR4-05） | 未并入 CHG-009——经评估理由成立（见 B）；切片 002 语义段零改动 | 下一批规约改动（SLC-003~006）收紧措辞时一并处置，并在该批 change 记录显式列入 | 4,5 |
| IR3-09 | info | 否 | open（新增） | 集成记录 note 关库信号链表述不精确：后端实收 SIGTERM 而非 SIGINT | 三份 integration note 写「个别后端在处理 Terminate 前收到 SIGINT」；实际 postmaster 收 SIGINT 后向各后端发 SIGTERM（日志 DETAIL「Signal sent by PID 490521」即 postmaster），后端回 FATAL 57P01。机制实质逐环正确，仅信号名张冠李戴（IR9R-04 同族） | 下批触碰 tests/integration（IR9R-05 夹具加固）时顺手更正 | 5 |

## 总结论

- 规约变化（CHG-009 设备口径批次）不触及 TASK-003 的定义、验收文本与证据口径；声明 1~4 全部独立核实为真，声明 5 的不并入理由成立。
- 重绑运行证据真实：本机干净检出独立复跑契约 4/4、集成 43/43，逐用例标题与绑定日志一致。
- 首跑失败为夹具收尾竞态的响亮假失败（14 次运行 1 次），不掩盖产品或断言缺陷；以复跑 43/43 重绑成立，失败日志与 note 如实。
- **verdict: TASK-003 = ready**（0 阻断；open 非阻断 4 条维持（IR3-03/05、IR3T-02/04）+ IR3-08 维持 + 新增 IR3-09）。
- 命令与输出汇总见 [evidence/task-004-review-4.log](../evidence/task-004-review-4.log)；一次性 worktree /tmp/rev-c9a 与实验副本 /tmp/fh-rev-c9b 均已删除；/tmp/fh-clean 受跟踪文件零改动。
