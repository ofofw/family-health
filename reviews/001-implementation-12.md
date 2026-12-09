# TASK-001 实现独立审查 · 第十二轮（增量：CHG-009 规约批次 04d3f1a + 证据重绑 027aed0 + 勘误 7e7c8b2 + 就绪复核收口 4a977ce；代码零改动的重绑审查）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-07 |
| HEAD | 4a977ce（4a977cec09e283e6764eebe8c2248d4f69108d3a）；受跟踪文件无改动；本轮增量 = `git diff 439bc8f 4a977ce`（cff7ebc 三任务收口 → a34c44c CHG-008 收口 → c04e267…add092d TASK-005/006 Android 实现与证据 → 04d3f1a CHG-009 规约批次 → 027aed0 重绑 → 7e7c8b2 勘误 → 4a977ce 就绪复核收口）；**本轮 TASK-001 范围内代码零改动** |
| SPEC_SHA256 | f5766001ea16688e6f5de8c7c8ca0fc8ce4a3c0a8e21581f4b2065c5c57c428b（实算一致；上轮 23993a92…；勘误前中间值 67d10e42… 只出现在 history，实查属实） |
| TASK_DEFINITIONS_SHA256 | 9ef68f118c2c4dd78b9249436453457e8be26980e30dc8d318ab51f537985d51（实算一致；TASK-001 八个定义字段逐字段 SAME——TASKDEF 变化只来自 TASK-007/008 的 title 与 blocking_decisions，程序化比对证实） |
| TASK-001 CODE | 0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9（与 TASK-003/004 同值，实算一致；`git diff ff807f2 4a977ce -- services/api tests/integration` 为空——自 CHG-008 起未变属实） |
| 本轮问题 | 规约摘要换绑（设备验收口径批次）后：① 声明 1/2 逐项核实（代码零改动、规约变化不触及三任务定义与验收文本）；② 规约变化是否使既有结论失效；③ 重跑证据是否成立，其中集成测试首跑失败（42/43）的处理是重点。 |
| 命令与输出 | 全文见 [evidence/task-004-review-4.log](../evidence/task-004-review-4.log)（与 TASK-003 第五轮、TASK-004 第四轮共用） |
| 结论 | **verdict: TASK-001 = ready**（0 阻断 / 1 新增 info IR12I-01；规约变化不触及本任务义务与证据口径，重绑运行证据真实且经本机独立复跑一致，首跑失败经代码级独立核实为夹具收尾竞态的响亮假失败） |

## A. 范围核对（声明 1、2 逐项）—— 通过

- **代码零改动属实**：`git diff 439bc8f 4a977ce --stat -- services/api tests/integration` 为空；对 ff807f2 同路径亦为空（CODE 摘要不变的原因）；三任务 CODE 摘要在干净检出（detached worktree /tmp/rev-c9a，用后已删）实算均为 0ffddea6…。
- **生成物逐字节新鲜**：`/tmp/fh-clean/services/api`（@ 04d3f1a，工作区干净）`npm run build && npm run test:contract && npm run test:integration` 全绿后 `git status --short` 为空——`contract.generated.json` 重新生成逐字节未变；openapi.json 不在 specs 的 6 文件 diff 中。
- **规约变化恰为任务书所列 6 文件**：acceptance.json / decisions.json / slices/001 / slices/002 / tasks.json / workflow.md。逐 diff 复核：acceptance.json 仅 AC-401 的 given（「雾紫视觉、系统放大字体和TalkBack」→「雾紫视觉」）与 AC-403/404 的 title/given/when/then（fh-api35 三模式 → fh-api29 只跑 normal；**then 的来源标注多列「启动命令」，加严非放宽**）。
- **三任务定义与验收文本零变化（程序化比对）**：TASK-001 的 id/title/slice/cases/required_evidence/allowed_paths/depends_on/blocking_decisions 八字段与 `git show 439bc8f:specs/tasks.json` 逐字段相同；31 条 cases 的验收文本零变化（TASK-001 = AC-001~014 全部一致）。TASKDEF 摘要只哈希 8 个定义字段（tools/check_specs.py `TASK_DEFINITION_FIELDS` 实读），TASK-002/005/006 的 status/evidence/note 记账变化（CHG-008 收口）不入摘要，「TASKDEF 变化只来自 TASK-007/008」表述精确成立。
- **设备用例边界**：AC-401/403/404 均 slice=SLC-005，不在任何已完成任务（含 TASK-001）的 cases 里；AC-003（本任务，患者建档）与 AC-403 只差一位编号，已分开核对互不相混。
- 切片 001/002 的 diff 仅首尾段（设备口径措辞），SLC-001 四操作的规约语义段零变化；workflow.md 仅证据层次段的设备口径一句。

## B. 规约变化影响评估 —— 不触及本任务的义务与证据口径

- AC-401/403/404 与 DEC-011/020/022 的修订、新增 DEC-023/024/025 全部落在设备层（AC-403/404 模拟器环境与模式、AC-401 真机给定的收缩、设备测试分工），不改变 TASK-001 的 cases（AC-001~014）、required_evidence（contract + integration + independent_review）、allowed_paths 与证据层次；SLC-001 四操作与共享层（幂等注册、解析器、游标）语义零变化。
- **现行记录的 environment 表述仍然属实**：DEC-020 修订后模拟器部署在用户自有 VPS（与构建服务器同机），DEC-023 的「一次只跑一个 Gradle / 一个模拟器」约束的是那台共享机；六份重绑记录的 environment 写的是「本机干净检出 /tmp/fh-clean @ 04d3f1a」，本机不是 DEC-020/023 所指的 VPS，表述不受影响、实测（本审查在同一检出复跑成立）为真。今后若在 VPS 上出集成证据，才需按 DEC-023 与 Gradle/设备运行互斥知会。
- **声明 5 评估：理由成立。** IR11I-01（切片 002「对象」澄清句的措辞张力，与 IR3-08/IR4-05 同源）是切片 002 语义措辞的收紧，与 CHG-009 的触发授权（用户当天三条设备决定）无关；CHG-009 对切片 002 的改动仅首尾段设备措辞，实查「观察值与版本」段未被触碰。并入会使（a）批次范围偏离用户授权的触发事项、（b）本已因勘误多换绑一次的摘要再变一次（九份运行证据与审查记录再次全量重绑）。三条均 info 级、按上下文读无矛盾、实现与契约一致，无「必须现在改」的硬约束；排期到下一批规约改动（SLC-003~006 细化）是相称的处置。建议在下一批 change 记录里显式列入这三条的处置，避免再次遗留。
- 未发现本该并入而未并、本该重跑而未重跑的事项。

## C. 回归结果 —— 一致

`/tmp/fh-clean`（@ 04d3f1a，干净）：build exit 0、契约 **4/4**、集成 **43/43**（slc001 15 + slc002 12 + slc002-review 16，FINAL_EXIT=0），跑后 `git status --short` 为空。逐用例标题剥离耗时后与 `evidence/task-001-contract.log`、`evidence/task-001-integration.log` **完全一致**（43/43 identical）。slc001 15 个用例（14 既有 + ff807f2 新增解析口径用例）逐条全绿，AC-010 的 frameworkErrors 断言（IR3-01/IR8I-01 修复体）在位且通过。另加 2 次全量集成复跑均 43/43（复现率抽样，见 D）。

## D. 首跑失败的独立判断 —— 假失败（夹具收尾竞态），以复跑 43/43 重绑成立

（日志与源码逐环核实，全文见共用日志第 5 节）

1. **不是断言失败**：`evidence/chg009-integration-attempt1-failed.log`（与主代理 /tmp 原件逐字节一致）是真实的一次 42/43；唯一失败 AC-103（slc002-review.test.mjs:426），报错 `terminating connection due to administrator command`（FATAL 57P01，经 pg-protocol 栈），日志里没有任何断言失败输出（grep AssertionError/期望 = 0）。该用例自己的 postgres 实例 21:50:30.403 收到 fast shutdown request，FATAL 在 9ms 后，✖ 紧随——失败发生在用例自身的 finally（`h2.stop()`）收尾中。「用例本体是否全部通过无法从日志确认」的备注如实（且保守：纯 pg-protocol 栈暗示用例体已完成，但 node:test 对错误窗口的归因与版本相关，保守措辞恰当；该用例本体在其余各次运行逐字断言通过）。
2. **因果链逐环独立核实为真**：harness.mjs stop() 顺序 app.close → pool.end → pg.stop；pg-pool 3.14.0 的 end() 经 _pulseQueue ending 分支同步清空 _clients 即回调（连接真正关闭前返回）；embedded-postgres stop() 非 Windows 路径 `kill('SIGINT')`（fast shutdown，与日志行吻合）；夹具 Pool 未挂 error 监听，idle 连接的 57P01 经 pg-pool makeIdleListener 走 `pool.emit('error')` 成为未捕获异常，被 node:test 记到当时活跃的用例。时序闭合。
3. **同一机制不会让断言被悄悄放过**：SIGINT 只能来自用例自身 finally 中被 await 的 stop()；`--test-concurrency=1` 下用例不重叠，postgres 不可能在别的用例进行中死亡——「请求因连接被杀而失败却落进期望错误分支」无发生路径；即便异常窗口错记到相邻用例，结果也是把好用例**标红**而非放行。方向上是响亮的假失败（exit 1），不会进假的 PASS。
4. **以复跑 43/43 重绑成立**；note 对机制的陈述与代码逐环相符、对不可证处（用例本体）留了保守余地，不属过度确定。一处措辞精度记 **IR12I-01**（info）：note 写「个别后端在处理 Terminate 前收到 SIGINT」——实际是 postmaster 收 SIGINT 后向各后端发 SIGTERM（日志 DETAIL「Signal sent by PID 490521」= postmaster），后端回 FATAL 57P01；机制实质不受影响。
5. **夹具加固延后可接受**：缺陷只产生响亮假失败；加固要改 `tests/integration/`，会变更 TASK-001/003/004 的代码摘要并再次作废全部运行证据，在本重绑批做的代价不成比例；TASK-007/008 的 device 证据走 VPS 上的 Android 运行器，不经此夹具，无须先行。最小加固建议：Pool 创建处 `pool.on('error', …)` 兜底 + stop() 在 `pool.end()` 后等真实连接关闭（按 stop 时的 totalCount 等 `remove` 事件，或有界宽限等待）再 `pg.stop()`；带变红→复绿证明（构造慢关闭连接的用例或 N 连跑复现）。复现率：主代理 7 次（1 失败）+ 就绪复核 4 次 + 本审查 3 次 = 14 次 1 次。

## E. 证据核对 —— 通过

- 六份重绑记录逐字段核对：spec_digest=f5766001…、code_digest=0ffddea6…（与实算一致）、exit_code=0、output_path 与实际日志相符、cases（integration = AC-001~014）与任务定义一致、无 AC-403/404 夹带。
- 日志一致性：三任务集成日志逐字节相同（同一次运行）；绑定集成日志与主代理复跑控制台日志逐字节相同；与 CHG-008 时期日志（`git show 027aed0^:evidence/task-001-integration.log`）逐用例标题一致（43=43，剥耗时后 differing=NONE），全文差异仅时间戳/进程号/端口/临时目录名/耗时/[pg] 前缀交错的运行噪声——声明 3 的「没有别的差异」属实。
- 换绑链：`027aed0`→`7e7c8b2` 九份运行证据仅 spec_digest 变化（67d10e42…→f5766001…）；`7e7c8b2`→`4a977ce` 九份仅 note 追加溯源与信号名更正（逐文件程序化比对 changed fields=['note']）。勘误提交对 decisions.json 纯文字（日期更正 + 原话逐字入档），规约语义零变化——运行 @ 04d3f1a 的证据绑到勘误后摘要成立。
- timestamp=2026-12-07T22:05:28+08:00 为记录写入时刻（六份同秒、与三份 .log 的 mtime 同刻）；运行时刻在日志内（pg 时间戳 21:49~21:51 与 22:03~22:04）；记录无把写入时间说成运行时间的表述。运行序列：绑定契约日志来自首跑链（契约 4/4 通过），绑定集成日志来自复跑（run2，43/43）——note 如实分别陈述。
- attempt1 失败日志如实归档（逐字节 = 主代理原件），未把 42/43 说成通过；environment 如实写「本机干净检出 /tmp/fh-clean @ 04d3f1a」，cases 只声明服务端验收，无真机/模拟器/服务器冒充。

## F. 门禁与检查器自测 —— 预期中间态，副本模拟归零

- `python3 tools/check_specs.py`：12 FAIL，仅一类「证据规约快照过期」×2 × TASK-001~006，成因即六份绑旧摘要的审查记录——与任务书预期完全一致；不计入本轮 finding。
- `python3 -m unittest discover -s tools/tests`：36 项 1 失败（test_baseline）；副本实验（六份审查记录换绑 f5766001…）→ check_specs PASS（0 FAIL）+ 36/36 OK——实证 test_baseline 的失败成因是同 12 条 validate 错误、换绑即归零（baseline-check.json 不是其成因），主代理收口动作充分。
- 副本已删除。

## G. 累计 findings（上轮 8 条逐条状态 + 新增 1 条）

| id | severity | blocking | status | title | detail | recommendation | review_rounds |
|---|---|---|---|---|---|---|---|
| IR8I-01 | info | 否 | resolved（维持） | 畸形 URL 绕过统一错误处理（=IR3-01） | 代码零改动，frameworkErrors 修复体与 AC-010 断言在位，本轮回归通过 | 无 | 8~12 |
| IR9I-01 | info | 否 | open（维持） | 共享层事项与 TASK-003 台账同源 | 成员 IR3-05（日志含路径文本）与 IR3T-04（直连注入两项断言）仍 open，IR3-06 已清理——维持 | 随 TASK-003 台账处置 | 9~12 |
| IR2-02 | low | 否 | open（维持） | 缓存键修复无回归锁定断言（黑盒固有限制） | contract.ts 零改动，红例仍不可构造 | 维持 | 2~12 |
| IR4-04 | info | 否 | open（维持） | 范围外/排除面内变化不作废任务证据（CHG-004 有意边界） | 有意边界，本轮无相关改动 | 维持 | 4~12 |
| IR5-04 | info | 否 | open（维持） | 排除面无结构钉住（与 IR4-04 同族） | 有意边界，本轮无相关改动 | 维持 | 5~12 |
| IR7I-03 | info | 否 | open（维持） | 生成器 deref 丢弃 $ref 同级键（纯文档字段） | gen-contract.mjs 与 openapi.json 零改动，接受备查不变 | 维持 | 7~12 |
| IR10I-01 | info | 否 | resolved（维持） | 解析器统一改变 SLC-001 契约外角落行为 | 钉住用例在位且本轮全绿（含 2 次补跑） | 无 | 10~12 |
| IR11I-01 | info | 否 | open（维持） | 切片 002「对象」澄清句广读与会话级键钉住行为的措辞张力（=IR3-08/IR4-05） | 未并入 CHG-009——经评估理由成立（见 B）；切片 002 语义段零改动，张力如旧 | 下一批规约改动（SLC-003~006）收紧措辞时一并处置，并在该批 change 记录显式列入 | 11,12 |
| IR12I-01 | info | 否 | open（新增） | 集成记录 note 关库信号链表述不精确：后端实收 SIGTERM 而非 SIGINT | 三份 integration note 写「个别后端在处理 Terminate 前收到 SIGINT（fast shutdown）」；实际 postmaster 收 SIGINT 后向各后端发 SIGTERM（日志 DETAIL 行「Signal sent by PID 490521」即 postmaster），后端回 FATAL 57P01。机制实质（fast shutdown 杀后端 → 57P01 → 无监听 error → 未捕获异常）逐环正确，仅信号名张冠李戴，与已更正的 IR9R-04 同族 | 下批触碰 tests/integration（IR9R-05 夹具加固）时顺手改为「postmaster 收 SIGINT 后向各后端发 SIGTERM」 | 12 |

## 总结论

- 规约变化（CHG-009 设备口径批次）不触及 TASK-001 的定义、验收文本与证据口径；声明 1~4 全部独立核实为真，声明 5 的不并入理由成立。
- 重绑运行证据真实：本机干净检出独立复跑契约 4/4、集成 43/43，逐用例标题与绑定日志一致（含与 CHG-008 时期日志的噪声级差异核对）。
- 首跑失败为夹具收尾竞态的响亮假失败（14 次运行 1 次），不掩盖产品或断言缺陷；以复跑 43/43 重绑成立，失败日志与 note 如实。
- **verdict: TASK-001 = ready**（0 阻断；open 非阻断 8 条维持 + 新增 IR12I-01）。
- 命令与输出汇总见 [evidence/task-004-review-4.log](../evidence/task-004-review-4.log)；一次性 worktree /tmp/rev-c9a 与实验副本 /tmp/fh-rev-c9b 均已删除；/tmp/fh-clean 受跟踪文件零改动。
