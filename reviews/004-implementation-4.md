# TASK-004 实现独立审查 · 第四轮（增量：CHG-009 规约批次 04d3f1a + 证据重绑 027aed0 + 勘误 7e7c8b2 + 就绪复核收口 4a977ce；代码零改动的重绑审查）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-07 |
| HEAD | 4a977ce（4a977cec09e283e6764eebe8c2248d4f69108d3a）；受跟踪文件无改动；本轮增量 = `git diff 439bc8f 4a977ce`（含 cff7ebc/a34c44c 收口、c04e267…add092d TASK-005/006 Android、04d3f1a/027aed0/7e7c8b2/4a977ce CHG-009 四提交）；**本轮 TASK-004 范围内代码零改动** |
| SPEC_SHA256 | f5766001ea16688e6f5de8c7c8ca0fc8ce4a3c0a8e21581f4b2065c5c57c428b（实算一致；上轮 23993a92…；勘误前中间值 67d10e42… 只出现在 history） |
| TASK_DEFINITIONS_SHA256 | 9ef68f118c2c4dd78b9249436453457e8be26980e30dc8d318ab51f537985d51（实算一致；TASK-004 八个定义字段逐字段 SAME——TASKDEF 变化只来自 TASK-007/008，程序化比对证实） |
| TASK-004 CODE | 0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9（与 TASK-001/003 同值，实算一致；`git diff ff807f2 4a977ce -- services/api tests/integration` 为空） |
| 本轮问题 | 规约摘要换绑（设备验收口径批次）后：① 声明 1/2 逐项核实；② 规约变化是否使既有结论失效；③ 重跑证据是否成立。**首跑集成运行中本任务用例 AC-103 被记失败（42/43），该失败是否为断言失败、有没有掩盖本任务行为缺陷，是本轮重点。** |
| 命令与输出 | 全文见 [evidence/task-004-review-4.log](../evidence/task-004-review-4.log)（与 TASK-001 第十二轮、TASK-003 第五轮共用） |
| 结论 | **verdict: TASK-004 = ready**（0 阻断 / 1 新增 info IR4-06；AC-103 首跑失败经代码级独立核实为夹具收尾竞态的响亮假失败，非断言失败、无缺陷被掩盖；重绑运行证据真实且经本机独立复跑一致） |

## A. 范围核对（声明 1、2 逐项）—— 通过

- **代码零改动属实**：`git diff 439bc8f 4a977ce --stat -- services/api tests/integration` 为空；对 ff807f2 同路径亦为空；三任务 CODE 摘要干净检出实算均为 0ffddea6…（worktree /tmp/rev-c9a，用后已删）。
- **生成物逐字节新鲜**：/tmp/fh-clean（@ 04d3f1a）build + 契约 + 集成全绿后 `git status --short` 为空；openapi.json 不在 specs 的 6 文件 diff 中。
- **规约变化恰为 6 文件**：acceptance.json 仅 AC-401 的 given 与 AC-403/404 的 title/given/when/then（fh-api29、只跑 normal、来源标注加「启动命令」——加严非放宽）；decisions.json 为 DEC-011/020/022 追加修订 + 新增 DEC-023/024/025；切片 001/002 仅首尾段；workflow.md 仅证据层次段设备口径；tasks.json 为 TASK-007/008 与六个已完成任务的 note。
- **三任务定义与验收文本零变化（程序化比对）**：TASK-004 的 8 个定义字段逐字段 SAME；10 条 cases（AC-102/103/105/109/110/111/112/115/116/121）验收文本零变化。TASKDEF 只哈希 8 个定义字段（check_specs.py `TASK_DEFINITION_FIELDS` 实读），「TASKDEF 变化只来自 TASK-007/008」精确成立。
- AC-401/403/404 均 slice=SLC-005、不在任何已完成任务的 cases 里；AC-103（本任务）与设备用例 AC-403 编号相邻已分开核对。

## B. 规约变化影响评估 —— 不触及本任务的义务与证据口径

- 设备批次（AC-401/403/404、DEC-011/020/022 修订、DEC-023~025）不改变 TASK-004 的 cases（操作 11~17 的识别核对与重复关联）、required_evidence（contract + integration + independent_review）、allowed_paths 与证据层次；识别端口注入、闸门式控制、乐观并发与墓碑重放的规约语义零变化。
- **environment 表述仍然属实**：六份记录写「本机干净检出 /tmp/fh-clean @ 04d3f1a」——本机不是 DEC-020/023 所指的用户 VPS/构建服务器，「一次只跑一个 Gradle / 一个模拟器」只约束那台共享机；本审查在同一检出独立复跑成立，表述为真。
- **声明 5 评估：理由成立。** IR4-05（=IR11I-01/IR3-08，切片 002「对象」澄清句广读覆盖会话级键的措辞张力）是语义措辞收紧，与 CHG-009 的用户授权触发事项（三条设备决定）无关；切片 002「观察值与版本」段实查未被本批触碰。并入会扩大批次范围偏离授权、并使本已多换绑一次的摘要再变一次；三条 info 级、按上下文读无矛盾，排期到下一批（SLC-003~006 细化）相称。建议下一批 change 记录显式列入处置。
- 未发现本该并入或本该重跑却未做的事项。

## C. 回归结果 —— 一致

/tmp/fh-clean（@ 04d3f1a，干净）：build exit 0、契约 **4/4**、集成 **43/43**（slc001 15 + slc002 12 + slc002-review 16），跑后 `git status --short` 为空。逐用例标题与 `evidence/task-004-contract.log`、`task-004-integration.log` 完全一致（43/43 identical）。**AC-103（首跑被记失败的用例）本轮复跑逐字断言通过**：409 VERSION_CONFLICT 带 conflict 不写入、旧识别任务只补 pending 字段不覆盖人工值，全部断言绿。slc002-review 16 用例全绿（含 INV-007 删除解除重复关联——IR4T-01 的补用例在位且通过）。另加 2 次全量复跑均 43/43。

## D. 首跑失败的独立判断 —— 假失败（夹具收尾竞态）；AC-103 无断言失败、无缺陷被掩盖；以复跑 43/43 重绑成立

（失败用例属本任务 cases，逐环源码核实全文见共用日志第 5 节）

1. **AC-103 不是断言失败**：attempt1 日志（与主代理 /tmp 原件逐字节一致）真实记录 42/43；唯一失败即 AC-103（slc002-review.test.mjs:426），报错 `terminating connection due to administrator command`（FATAL 57P01）经 pg-protocol 栈（parseErrorMessage → Socket.onStreamRead），**日志里没有任何断言失败输出**（grep AssertionError/期望 = 0）。该用例自己的 postgres 实例（21:50:29.756 启动）在 21:50:30.403 收到 fast shutdown request，FATAL 在 9ms 后，✖ 紧随——失败发生在用例自身 finally 的 `await h2.stop()` 收尾中（用例结构实读证实：独立 harness + try/finally）。「用例本体是否全部通过无法从日志确认」的备注如实且保守；AC-103 用例本体在本审查复跑及其余各次运行中逐字断言通过。
2. **因果链逐环独立核实为真**：harness stop() 顺序 app.close → pool.end → pg.stop；pg-pool 3.14.0 的 end() 经 _pulseQueue ending 分支同步清空 _clients 即回调（在连接真正关闭前返回，_remove 的 client.end 回调尚未执行）；embedded-postgres stop() 非 Windows 路径 `kill('SIGINT')`（postgres fast shutdown，与日志「received fast shutdown request」吻合；postmaster 再向各后端发 SIGTERM，后端在处理客户端 Terminate 前退出并回 FATAL 57P01——日志 DETAIL「Signal sent by PID 490521」即 postmaster）；夹具 Pool 未挂 error 监听，idle 连接的 57P01 经 pg-pool makeIdleListener 走 `pool.emit('error')` 成为未捕获异常，被 node:test 记到当时活跃用例（日志「test at slc002-review.test.mjs:426:1」实证）。时序闭合，产品代码（services/api）不在因果链上。
3. **同一机制不会让本任务断言被悄悄放过**：SIGINT 只能来自用例自身 finally 中被 await 的 stop()；`--test-concurrency=1` 下用例不重叠，postgres 不可能在用例进行中死亡——「识别/确认/驳回请求因连接被杀而失败，恰好落进期望错误响应分支（409/404/422）」无发生路径；即便异常窗口错记到相邻用例，结果也是把好用例**标红**（exit 1）而非放行。本任务的期望错误响应用例（AC-112 各类 409、清除后 404、401 先于一切等）在复跑与本审查复跑中逐条通过且六表快照断言成立，未见断言被顶替的痕迹。
4. **以复跑 43/43 重绑成立**；note 对机制的陈述与代码逐环相符、对不可证处（用例本体）留保守余地，不属过度确定。一处信号链措辞精度记 **IR4-06**（info，与 IR12I-01/IR3-09 同源）：note 写后端「收到 SIGINT」，实为 postmaster 收 SIGINT 后向各后端发 SIGTERM。
5. **夹具加固延后可接受**：缺陷只产生响亮假失败；加固要改 `tests/integration/`，会变更 TASK-001/003/004 的代码摘要并再次作废全部运行证据，在本重绑批做的代价不成比例；TASK-007/008 的 device 证据走 VPS 上 Android 运行器不经此夹具，无须先行。最小加固：Pool 创建处 `pool.on('error', …)` 兜底 + stop() 在 pool.end() 后等连接真正关闭（按 stop 时 totalCount 等 `remove` 事件，或有界宽限等待）再 pg.stop()；带变红→复绿证明（慢关闭连接用例或 N 连跑复现）。复现率：14 次运行 1 次。

## E. 证据核对 —— 通过

- 六份重绑记录逐字段核对：spec_digest=f5766001…、code_digest=0ffddea6…、exit_code=0、output_path 相符、cases（integration = 10 项，与任务定义一致）无设备层夹带。
- 三任务集成/契约日志逐字节相同（同一次运行）；绑定集成日志 = 主代理复跑控制台日志（run2 43/43，逐字节）；与 CHG-008 时期日志（`git show 027aed0^:…`）逐用例标题一致（43=43、differing=NONE），差异仅时间戳/进程号/端口/临时目录/耗时/[pg] 前缀噪声——含 AC-103 在内没有用例被换、被删或被改标题。
- 换绑链：027aed0→7e7c8b2 仅 spec_digest（67d10e42…→f5766001…）；7e7c8b2→4a977ce 九份运行证据逐文件仅 note 变化（程序化比对 changed fields=['note']×9）；勘误提交对 decisions.json 纯文字（日期更正 + 原话逐字入档），语义零变化——运行 @ 04d3f1a 的证据绑到勘误后摘要成立。
- timestamp=22:05:28+08:00 为记录写入时刻（六份同秒 = 三份 .log mtime）；运行时刻在日志内 pg 时间戳（21:49~21:51 首跑链 / 22:03~22:04 复跑）；无把写入时间说成运行时间的表述。绑定契约日志来自首跑链（契约 4/4）、绑定集成日志来自复跑（run2），note 如实分别陈述。
- attempt1 失败日志如实归档、未把 42/43 说成通过；environment 如实「本机干净检出」；cases 只声明服务端验收（识别端口为确定性替身/测试假端口），无真机/模拟器/真实 OCR 冒充。

## F. 门禁与检查器自测 —— 预期中间态，副本模拟归零

- check_specs.py：12 FAIL，仅「证据规约快照过期」×2 × TASK-001~006（六份审查记录绑旧摘要），与任务书预期一致。
- unittest：36 项 1 失败（test_baseline）；副本实验（六份审查记录换绑 f5766001…）→ check_specs 0 FAIL + 36/36 OK——换绑即归零，收口动作充分；副本已删除。

## G. 累计 findings（上轮 6 条逐条状态 + 新增 1 条）

| id | severity | blocking | status | title | detail | recommendation | review_rounds |
|---|---|---|---|---|---|---|---|
| IR4-01 | low | 否 | resolved（维持） | services/api/README.md 未随实现更新 | 前轮已同步；代码零改动，维持 | 无 | 2~4 |
| IR4-02 | info | 否 | resolved（维持） | 操作 11~14 重放在回收站资料上回放原响应的规约未明文处 | CHG-008 已明文进切片 002 并由 ff807f2 用例钉住，本轮全绿 | 无 | 3,4 |
| IR4-03 | info | 否 | resolved（维持） | review.ts 头注释与 claimIdempotency 次序的表述差 | 代码零改动，可观察行为一致 | 无 | 3,4 |
| IR4T-01 | low | 否 | resolved（维持） | INV-007 删除解除重复关联无用例钉住 | slc002-review 的 INV-007 用例（ff807f2 前后补）在位，本轮复跑通过（关联行消失、对方 version+1、恢复不复活） | 无 | 3,4 |
| IR4-04 | info | 否 | resolved（维持） | 解析器统一改变契约外角落行为 | 钉住用例在位且本轮全绿 | 无 | 3,4 |
| IR4-05 | info | 否 | open（维持） | 切片 002「对象」澄清句广读与会话级键钉住行为的措辞张力（=IR11I-01/IR3-08） | 未并入 CHG-009——经评估理由成立（见 B）；切片 002 语义段零改动 | 下一批规约改动（SLC-003~006）收紧措辞时一并处置，并在该批 change 记录显式列入 | 3,4 |
| IR4-06 | info | 否 | open（新增） | 集成记录 note 关库信号链表述不精确：后端实收 SIGTERM 而非 SIGINT | 三份 integration note 写「个别后端在处理 Terminate 前收到 SIGINT」；实际 postmaster 收 SIGINT 后向各后端发 SIGTERM（日志 DETAIL「Signal sent by PID 490521」即 postmaster），后端回 FATAL 57P01。机制实质逐环正确，仅信号名张冠李戴（IR9R-04 同族） | 下批触碰 tests/integration（IR9R-05 夹具加固）时顺手更正 | 4 |

## 总结论

- 规约变化（CHG-009 设备口径批次）不触及 TASK-004 的定义、验收文本与证据口径；声明 1~4 全部独立核实为真，声明 5 的不并入理由成立。
- 首跑中被记失败的 AC-103 是本任务用例——经独立核实为夹具收尾竞态的响亮假失败：非断言失败、无任何断言失败输出、产品代码不在因果链上、同一机制不产生假 PASS；该用例本体在复跑与本审查独立复跑中逐字断言通过。以复跑 43/43 重绑成立，失败日志与 note 如实（复现率 14 次运行 1 次）。
- 重绑运行证据真实：本机干净检出独立复跑契约 4/4、集成 43/43，逐用例标题与绑定日志一致。
- **verdict: TASK-004 = ready**（0 阻断；open 非阻断 1 条维持（IR4-05）+ 新增 IR4-06）。
- 命令与输出汇总见 [evidence/task-004-review-4.log](../evidence/task-004-review-4.log)；一次性 worktree /tmp/rev-c9a 与实验副本 /tmp/fh-rev-c9b 均已删除；/tmp/fh-clean 受跟踪文件零改动。
