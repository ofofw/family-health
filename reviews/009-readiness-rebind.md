# CHG-009 切片就绪重绑独立审查（SLC-001 / SLC-002 复核）

- 审查角色：独立审查员（本报告），独立于实现代理（主代理）。只读审查；仓库受跟踪文件零改动，仅新建本报告与 `evidence/slc-readiness-review-chg009.log`。
- 所审 HEAD：`7e7c8b2f35e24db20a9c16e480c70f1698abf652`（受跟踪文件无改动；上轮基线 `add092d`；本批三提交：`04d3f1a` 规约批次 10 文件 → `027aed0` 证据重绑 19 文件 → `7e7c8b2` 勘误 14 文件）。
- 三项摘要（本机实测，`tools/check_specs.py`）：
  - SPEC = `f5766001ea16688e6f5de8c7c8ca0fc8ce4a3c0a8e21581f4b2065c5c57c428b`（旧 `23993a92…`；勘误前中间值 `67d10e42…` 仅出现在两份就绪记录 history 的上一条，实测属实）
  - TASKDEF = `9ef68f118c2c4dd78b9249436453457e8be26980e30dc8d318ab51f537985d51`（旧 `bddf222b…`）
  - CODE：TASK-001/003/004 = `0ffddea6…`，TASK-002/005~008 = `6fa53977…`（自 CHG-008 起未变，实测一致）

**结论先行：SLC-001 `verdict: rebind_ready`；SLC-002 `verdict: rebind_ready`。0 阻断 / 6 非阻断（IR9R-01~06）。** 规约改写落在用户授权范围内（原话经会话记录逐字核实），重绑后的运行证据真实且经本机独立复跑一致，首跑失败经代码级核实为夹具收尾竞态的假失败（详见 D），以复跑 43/43 重绑成立。

## 授权背景评估

用户原话核验方式：用 `t3_thread_read` 直读会话线程 [家庭病例管理 App 需求与设计](t3-thread://v2/d5e78492-f869-4325-94ec-05c2dfdd1858/f2630982-7333-49b0-a51d-90e4fac88f9d) 的活动记录（位置 5506~5563 一带），对 `changes/009` 第 2 节的每条引文逐字比对并核对时间戳（会话存储为 UTC，+0800 与记录一致：10:24=02:24:31Z、13:45=05:45:57Z、13:51=05:51:58Z、19:13=11:13:52Z、19:15=11:15:35Z、21:23=13:23:47Z）。结果：**六处用户消息全部逐字一致**；19:15 两个选项的原文一致（内层「」在记录里改排为『』属引号嵌套排版，非文字改动）；13:53 主代理预告范围的原文确实含「AC-401/403/404 去掉『系统放大字体』（以及 TalkBack，如果也去掉）」；§1「T3 的设备工具在本环境被关闭」有当次 `device_list` 被拒的工具记录佐证。第 2 节的「对应关系」自述（DEC-023←19:13+21:23、DEC-024←13:51+21:23、DEC-025←10:24 第 3 条）与引文一一对应，自洽；10:24 消息的「三条」结构经主代理 10:27 的逐条回复（方案乙机器条件 / 第 2 条 TalkBack 安装包 / 第 3 条只反馈不提交）旁证。

### (a) 改写范围是否恰好等于授权、有无借机放宽别的门槛

**结论：在授权范围内，未发现放宽其他门槛。**逐字段对照 `git diff add092d 04d3f1a -- specs/`：

- **AC-403/404**：给定/当/则的改写与 19:13+21:23 选项 1 原文逐点对应（环境 Android 10 模拟器、只跑正常模式、TalkBack 去掉）。`then` 保留「全部通过且无跳过」「证据标明模拟器来源」「模拟器证据只支撑本条，不冒充 AC-401 真机」三要素，来源标注还多列一项「启动命令」（与 DEC-011 的来源四项对齐）——是加严不是放宽。
- **AC-401（真机用例）给定去掉「系统放大字体和TalkBack」**：三句授权原话确实都没区分真机与模拟器；「不需要字体放大的功能」是对产品功能级的否定（App 本无自带缩放，语义上只能落到「不再按放大字体验收」），选项 1 的「TalkBack 也去掉」挂在「验收」整体上而非仅模拟器。主代理在 13:53 把范围明确预告为 AC-401/403/404（会话原文在案），用户此后未表异议且继续推进（19:13、21:23）。故 AC-401 的改写有授权依据；它不改变 AC-401 的用例性质（仍真机、仍 SLC-005 发布门槛、状态仍 specified）。这是一次真实的验收范围收缩（放大字体与读屏自此无验收证据），但恰是用户授权的收缩，且 DEC-024 明文「不得声称已验证」并附回退条款——符合 AGENTS.md 规则 2「依据实际用户授权」与规则 5 的边界。
- **TASK-007/008**：定义字段逐项核对，除 title、status、blocking_decisions（加 DEC-023/024）、note 外零变化（requirements、allowed_paths、required_evidence（仍含 device + independent_review）、depends_on 均未动）；done ≠ 设备验收通过、AC 状态保持 specified 的口径在 note 与 README 中保持。
- **blocked → planned**：成立。blocked 的原因是「需要可运行模拟器的环境」，该环境已客观存在（用户自有 VPS 上的 AVD fh-api29，12-05 曾在其上跑出 normal 5/5；DEC-023 已采纳），下一步（用户触发 normal 运行、核对来源后登记）已在 note 写明；12-05 的探路运行被明确标注「旧代码、不作证据」。状态置 planned（而非 in_progress）与「等用户触发」的事实相符。
- **一处与预告的偏差，方向安全**：13:53 预告说「不用重跑集成测试，只需重绑」，实际做了干净检出重跑（并暴露了首跑失败）——多做了验证，没有少做。

### (b) AGENTS.md 规则 2 红线与「验收期望不得削弱」

**结论：未触红线。**设备验收义务一项不少地留在 TASK-007/008（required_evidence 仍含 device；AC-403/404 由设备验收任务承担的架构未变；AC-401 只认真机）。DEC-020「构建机只读、不在其上装模拟器」的撤销有明确用户依据：模拟器所在的 VPS 是用户自有机器，由用户自行部署并触发（19:13），工具链版本一项未动。风险与缓释：构建/集成/设备同机、软件模拟慢、磁盘仅余约 2.5G——这些代价在 DEC-023（一次只跑一个 Gradle、一个模拟器，开跑前后相互知会）、runbook §1/§7（磁盘紧、铁律速记）与 changes/009 §6 都有明文；测试侧曾直推 main 的前科（67e516e）以 DEC-025「不提交、不推送」制度化封堵。残余风险是流程性（共享机的资源争抢靠知会而非硬隔离），已在档，不构成阻断。

### (c) 日期笔误与「事后勘误再换绑」的定级

**结论：非阻断，定 low（IR9R-03）。**事实链：规约批次与重绑提交把 DEC-024/025 与 changes/009 §2 的日期记为 2026-12-06（实为 12-07），且当时只有转述；第三个提交（7e7c8b2）在收口前更正日期、逐字补入原话，并使规约摘要再变一次（67d10e42 → f5766001），九份运行证据与两份就绪记录随之二次换绑。评估：错误方向不偏袒任何一方、勘误发生在收口与独立审查之前、勘误前后规约语义零变化、最终状态的引文经本审查逐字核实为真——故不构成假证据或硬矛盾。但这是上轮 IR8R-04（用户决策应逐字入档）同类缺陷的再次发生（先转述后补引），代价是一次完整的二次换绑；本批有六条证据记录的 note 里同时写着「04d3f1a 后重绑：只换规约摘要」与新摘要两个版本的事实，追溯链稍绕但完整。建议：用户级决策落规约前先对照会话记录取原话与时间戳，避免「落批→勘误→再换绑」的往返。

## A. 规约批次逐文件核对——通过

`git diff add092d 04d3f1a --stat` 恰为 changes/009 §3 所列 10 文件；`openapi.json`、`services/api/src/http/contract.generated.json`、`apps/android/`、`tests/android/`（代码）、`tools/` 在三个提交中零改动（三提交合计 diff 中无这些路径，代码摘要实测未变佐证）。在 `/tmp/fh-clean/services/api`（@ 04d3f1a）`npm run build` 后 `git diff --exit-code src/http/contract.generated.json` 无输出——生成物可由 openapi.json 重复生成且逐字节新鲜。

## B. 内部一致性——通过，两处文档滞后记 IR9R-01/02

- AC-401/403/404 ↔ DEC-011/020/022 修订 ↔ DEC-023/024/025 ↔ tasks.json（TASK-007/008）↔ 两份切片首尾段 ↔ workflow.md ↔ runbook ↔ tests/android/README.md ↔ README.md 交叉核对：措辞一致，无互相矛盾。
- 残留检查（三模式 / fh-api35 / google_apis / API 35 / large-font / talkback / 构建机不装模拟器 / TASK-002 挂 AC-403）：全树命中仅落在 (1) 历史与修订叙述（DEC-011/020/022 的「原句 + 修订说明」、tasks.json 历史备注「仅作追溯」、runbook 历史/附录、evidence/README 归档描述）；(2) 明示暂留的代码与测试表述（`run-device.mjs`/`device/*.kt` 注释与 large-font/talkback 可选模式——TASK-007 note 写明「现在改会变代码摘要」，changes/009 §6.3 明示暂留）；(3) 本报告核对的审查记录本身。规约与导航文档中无任何仍把旧口径当现行验收前提的句子；「TASK-002 挂 AC-403」仅存于 tasks.json TASK-002 note 的历史段（已标仅作追溯）。
- DEC-024 两句事实陈述对照实现核实为真：`apps/android` 主源码（app/src/main）grep fontScale/density/Accessibility 零命中（唯一命中在测试源的 RehearsalHooks.kt，属排练钩子非产品代码）；触控目标 ≥48dp 断言保留（`DeviceTestSupport.assertTouchTargetAtLeast48dp` 及 Slice002DeviceTest 多处调用）。
- DEC-023 环境参数（fh-api29、1080x2340@440dpi、2 核 1536MB、冷启动 3–4 分钟、无 KVM、emulator 37.3.10 + android-29 default x86_64 r8）与 runbook §1 表、TASK-007/008 note 一致；runbook 引用的退出码 0~6、`--mode` 语义、报告路径 `tests/android/device/build/reports/device-normal.json`、junit 路径、`fh-emu`（VPS 侧工具，仓库不含属预期）与 `run-device.mjs` 实现逐项相符；tests/android/README.md 的退出码行与两个运行器一致。

## C. 重绑后的运行证据——通过

本机干净克隆 `/tmp/fh-clean`（origin fetch 后确认 @ 04d3f1a、工作区干净）执行 `npm run build && npm run test:contract && npm run test:integration`：契约 **4/4**、集成 **43/43**（slc001 15 + slc002 12 + slc002-review 16），与九份重绑记录声称一致。逐用例标题剥离耗时后与 `evidence/task-001-contract.log`、`evidence/task-001-integration.log` diff 为空；task-001/003/004 六份日志逐字节相同（同一运行，三任务同 allowed_paths）；`evidence/task-001-integration.log` 与主代理复跑日志 `/tmp/fh-chg009-integration.log` 逐字节相同——重绑所绑的就是那次 43/43 复跑。跑后 `git status --short` 为空。另加跑 3 次全量集成均 43/43（见 D）。

## D. 首跑失败的独立判断——假失败（夹具收尾竞态），重绑成立

**日志事实**：`evidence/chg009-integration-attempt1-failed.log` 是真实的一次 42/43（与 `/tmp/fh-chg009-integration-attempt1-failed.log` 逐字节一致；对应控制台 INTEGRATION_EXIT=1 @ 04d3f1a、dirty=0）。唯一失败 AC-103（slc002-review.test.mjs:426），报错为 `terminating connection due to administrator command`（PostgreSQL 57P01，经 pg-protocol 栈），**不是断言失败**：日志里没有任何断言失败输出；该用例的 postgres 实例在 21:50:30.403 收到 fast shutdown request，✖ 落盘紧随其后——失败发生在该用例自己的 `finally` 收尾（`h2.stop()`）进行中。

**机制逐环核实（全部属实）**：
1. `tests/integration/harness.mjs` `stop()` 顺序为 app.close() → pool.end() → pg.stop()；
2. pg-pool 3.14.0 的 `end()`（node_modules/pg-pool/index.js `_pulseQueue` ending 分支）对 idle 客户端调 `_remove(client)` 不传回调：`_clients` 被同步清空后**立即**执行 `_endCallback()`——即 `pool.end()` 在底层连接真正关闭前就已返回；
3. embedded-postgres 的 `stop()` 在非 Windows 路径 `kill('SIGINT')` → postgres fast shutdown（与日志「received fast shutdown request」吻合）；
4. 夹具的 `Pool` 未挂 `error` 监听：已归还连接收到 57P01 时经 pg-pool 的 idleListener 走 `pool.emit('error', …)`，EventEmitter 的 error 事件无监听即抛出，成为未捕获异常，被 node:test 记到当时活跃的用例（AC-103，正处其 finally）。时序上所有环都在，因果闭合。

**三问回答**：
1. **以复跑 43/43 重绑成立，不掩盖产品或测试断言缺陷。**失败点整个位于夹具收尾路径（pool.end 的提前返回 × SIGINT 快速关库 × 缺 error 监听），产品代码（services/api）不在因果链上；复现率实测 11 次运行 1 次（主代理 7 次 + 本审查 4 次，全部通过 except 首跑），与「竞态偶发」一致；AC-103 用例本体在其余各次运行逐字断言通过。方向上是**假失败**（把好测试标红），门禁表现为响亮的退出码 1——不会放进假的 PASS。
2. **同一机制不会让断言被悄悄放过。**SIGINT 只能来自 `stop()`，而 `stop()` 只在用例自己的 finally（或文件级 after）中且被 await——`--test-concurrency=1` 下用例不重叠，postgres 不可能在别的用例进行中死亡；即使异常窗口落到相邻用例，结果是把好用例**标红**而不是放行。57P01 若击中进行中的查询会以异常冒泡使该用例响亮失败；把连接错误误当「期望错误响应」需要 postgres 在某用例体执行中途被停——现有生命周期下不存在该路径。
3. **加固延后到下一批可接受。**理由：缺陷只产生响亮的假失败、不产生假证据；加固（Pool 挂 error 监听、等连接关闭后再停库）要改 `tests/integration/`，会变更 TASK-001/003/004 的代码摘要并再次作废全部运行证据，在本重绑批做的代价不成比例；TASK-001/003/004 三份 integration 记录的 note 对此事的说明**如实**（保留了失败日志、写明「用例本体是否全部通过无法从日志确认，原始异常会被收尾中的异常顶替」、列了 7 次运行分布、把加固列入待办并说明理由）。建议下批加固时带变红证明（构造慢关闭连接的用例或 20 连跑复现），并顺手修正 note 中的信号名（见 IR9R-04）。

## E. 证据记录核对——通过（一处表述精度记 IR9R-06）

九份重绑记录（task-001/003/004 的 contract+integration、task-002/005-integration-t6、task-006-integration）逐字段核对：spec_digest 全部 `f5766001…`；code_digest 与实算一致（0ffddea6… / 6fa53977…）；exit_code=0；output_path 与实际日志相符且 task-001-integration.log 即复跑 43/43 那次（逐字节验证）；cases 声明与任务口径一致（无 AC-403/404 夹带）；environment 如实区分「本机干净检出 /tmp/fh-clean @ 04d3f1a」与「构建服务器（TASK-006 时代，未重跑）」。TASK-002/005/006 三份在 `027aed0` 的实际变化是 **spec_digest + note 追加重绑说明段**（运行数据字段 timestamp/exit_code/output_path/cases/code_digest/environment 零变化），在 `7e7c8b2` 仅换 spec_digest——任务书「只有一个字段变化」的说法不够精确，但实质（运行数据不动、只换绑定）成立，记 IR9R-06。`timestamp` 是记录写入时间（22:05:28+08:00），晚于运行时刻（日志内 pg 时间戳 21:49~21:51）；note 与 environment 绑定的是运行本身，无把写入时间说成运行时间的表述。首跑失败日志如实保留、无删改。

## F. 就绪记录——通过

两份 `reviews/00N-slice-readiness.json`：`spec_digest`=`f5766001…`、`task_definitions_digest`=`9ef68f11…` 均指向新摘要；history 最后两条与 `027aed0`（绑中间值 `67d10e42…`，该中间值确实只出现在 history）和 `7e7c8b2`（换绑勘误后摘要）一一对应，两条 summary 的陈述（切片条款逐字节未变、变化只在 AC/任务清单/首尾段、勘误只有 decisions.json 文字变化）经 diff 逐项核实属实；「独立复核结论见下一条」指向本审查收口后由主代理补记的条目，属预期中间态。findings 无 open 阻断项；001 的 IR4-04/IR5-04 为长期接受的 info 备查项。上轮 IR8R-01~07 后续：01（占位符）已修（tasks.json 无残留 `{…}`）、02（tests/android/README:37）已按 TASK-007/008 口径回改、03（runbook 状态超前）随 runbook 重写消除、04（逐字入档）在本批 DEC-023~025 已实践但规约批次先转述后勘误的路径说明流程仍需前置（见 IR9R-03）、05/07 closed、06（baseline-check 重跑）按计划留待收口 EV-SPEC-011。

## G. 门禁与检查器自测——通过（中间态恰为该剩的）

- 仓库内只读 `python3 tools/check_specs.py`：**12 条 FAIL，仅一类**「证据规约快照过期」，TASK-001~006 各 2 条，成因即六份独立审查记录（task-001-review-11、task-003-review-4、task-004-review-3、task-002-review-9、task-005-review-t6、task-006-review）绑旧摘要 `23993a92…`——与任务书预期完全一致；changes/009 §5 的 34→12 算术自洽（9 份运行证据 + 2 份就绪记录换绑消除 22 条，剩 6×2）。
- `python3 -m unittest discover -s tools/tests`：36 项中 1 项失败（`test_baseline`，基线记录绑旧摘要）——与预期一致。
- 副本实验（`/tmp/fh-rev-r9` @ 7e7c8b2，六份审查记录 spec_digest→`f5766001…`、code_digest→各任务当前值）：`check_specs.py` **PASS（0 FAIL）**、`unittest` **36/36 OK**。副本已删除。`evidence/baseline-check.{json,log}` 仍为 EV-SPEC-010（待收口重跑 -011），按任务书不属本轮问题。

## H. 非规约文档——基本相符，两处滞后记 IR9R-01/02

changes/009 §1/§3~§6 与三提交 diff 逐条相符（§3 表格与逐文件 diff 一致；§5 的「TASK-001/003/004 重跑后重绑、TASK-002/005/006 只换摘要」与实际做法一致；§6 第 3 条明示的代码暂留与实际残留范围一致）；runbook 重写后与新规约一致、不再有把 AC-403 设备证据说成 TASK-002 门槛的句子；tests/android/README.md 与 runbook/运行器一致。两处滞后：`evidence/README.md` 的 TASK-002 段仍按 CHG-008 口径描述设备层（IR9R-01）；`README.md:36`「规约摘要自 CHG-008 起未变」已失效（IR9R-02）——两处均为非规约文档、不进摘要与门禁，属收口顺手项。

## I. JSON 落盘格式——通过

本批三提交改动的 JSON 共 14 份，逐一与 `json.dumps(indent=2, ensure_ascii=False)+'\n'` 规范字节比对，全部一致。

## Findings

| id | severity | blocking | status | title | detail | recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| IR9R-01 | low | false | open | evidence/README.md 设备层段仍为 CHG-008 口径 | 该文件本批未改：仍写「AC-403『Android 模拟器三模式』（normal/large-font/talkback）」「environment 必须写明 …TalkBack 来源与 sha256」「AC-401（真机）原文不动」「设备证据等用户指定具备 Android 模拟器的环境」——与 CHG-009 后的 AC-403/404（fh-api29、只跑 normal、来源四项含启动命令、AC-401 给定已改、环境已定为用户 VPS）不符。它是 AGENTS.md 阅读顺序引用的证据格式入口，误导风险高于普通文档。 | 收口提交按 DEC-023/024/025 改写该段（模式、来源四项、VPS 入口与带回清单指向 runbook §5/§6）。 |
| IR9R-02 | low | false | open | README.md:36「规约摘要自 CHG-008 起未变」已失效 | CHG-009 两次改变规约摘要（现 `f5766001…`）；该句与 EV-SPEC-010 描述仍停留在 TASK-006 收口时点。 | 随收口 EV-SPEC-011 重跑一并更新该行（新 EV-SPEC 编号 + 当前摘要），与 IR8R-06 同一顺手项。 |
| IR9R-03 | low | false | open | 用户决定日期笔误 + 转述先行，勘误致摘要二次变化 | 04d3f1a/027aed0 把 2026-12-07 的决定记为 12-06 且仅有转述；7e7c8b2 勘误并补原话，规约摘要 67d10e42→f5766001，九份运行证据与两份就绪记录二次换绑。语义零变化、收口前自纠、原话经本审查逐字核实为真——不阻断；但属 IR8R-04（逐字入档）同类缺陷复发，且往返成本高（11 条记录重绑两次）。 | 用户级决策落规约前先从会话记录取原话与时间戳入档；给重绑脚本加「日期与引文已对源核对」自检。 |
| IR9R-04 | info | false | open | 首跑失败 note 中信号名误写 SIGTERM（实为 SIGINT） | TASK-001/003/004 integration note 写「收到 SIGTERM 回 FATAL 57P01」；embedded-postgres 实际 `kill('SIGINT')`（postgres fast shutdown，日志行「received fast shutdown request」亦为 SIGINT 语义）。机制描述其余部分与代码逐环相符。 | 下批触碰 tests/integration 或这三份记录时顺手更正信号名；不影响任何绑定与门禁。 |
| IR9R-05 | info | false | open | 集成夹具收尾竞态（假失败源）延后加固，应带变红证明 | pg-pool 3.14.0 `end()` 在连接真正关闭前返回（_pulseQueue ending 分支同步清空 _clients 即回调）、embedded-postgres `stop()` 发 SIGINT 快速关库、夹具 Pool 无 error 监听——三者合成 11 次运行 1 次的响亮假失败。延后决定本身可接受（见 D-3）。 | 下批：`pool.on('error', …)` 兜底 + 等待连接关闭（或核实 pg-pool 新版行为）后再 `pg.stop()`；修复用「模拟慢关闭连接」或连跑复现做变红→复绿证明；届时 TASK-001/003/004 证据随代码摘要一并重取。 |
| IR9R-06 | info | false | closed | 「只换 spec_digest」的表述与 t6 三份记录的实际 diff 不够精确 | task-002/005/006 三份在 027aed0 除 spec_digest 外还追加了重绑说明段（note）；运行数据字段确零变化，实质成立，任务书措辞偏窄。记录本身的 note 追加是本仓库历来的溯源惯例，无缺陷。 | 无需改仓库；本轮报告已按实际 diff 记录，后续任务书描述按「spec_digest + 溯源 note」书写。 |

## 总结论

- **首跑失败处理方式**：真 42/43、假失败（夹具收尾竞态，D 三问已答：重绑成立／不能造成假 PASS／延后加固可接受）；失败日志如实归档，三份 note 如实。以复跑 43/43 重绑的运行证据成立。
- **SLC-001 `verdict: rebind_ready`**；**SLC-002 `verdict: rebind_ready`**。0 阻断 / 6 非阻断。
- 收口待办（不阻断本 verdict）：六份审查记录换新（副本模拟已验证门禁归零）、IR9R-01/02 文档顺手项、EV-SPEC-011 重跑、两份就绪记录补记本复核结论、IR9R-03/04/05 按建议排期。
- 命令与输出汇总见 [evidence/slc-readiness-review-chg009.log](../evidence/slc-readiness-review-chg009.log)；审查副本 /tmp/fh-rev-r9 已删除。
