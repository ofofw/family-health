# SLC-001 就绪重绑审查（CHG-005，第五轮）

- 审查者：独立审查员 claude-sonnet-5-5（跨供应商，与主代理无关），只读审查
- 输入：工作树未提交改动（基线 main@b6af126）+ changes/005-symlink-and-tasks-keys.md
- 日期：2026-12-01 21:46（+08:00 时点复核；所有实验与测试均在 /tmp/fh-rev6 副本上串行执行，真实仓库只读）

## 一、范围与方法

CHG-005 合并加固两项遗留（IR4-03 符号链接逃逸、IR3-05 tasks.json 未知键），全部落在 `tools/check_specs.py` + 自测 + 三处措辞。本次审查：

1. `git status --short` / `git diff` 核实改动面恰为 9 个修改文件 + 新增 changes/005，无其他漂移（审查结束前复算一次，期间零变化）；
2. 复算四个冻结值（SPEC / TASKDEF / TASK-001 范围 CODE / 全量 CODE）；
3. 在 /tmp/fh-rev6/attack 副本（tar 复制，node_modules 符号链接回真仓库）上先模拟重绑得到 PASS 基线，再做 8 项 IR4-03 复现攻击 + 17 项新逃逸探测；
4. 用 `git show HEAD:tools/check_specs.py` 取旧实现，在同一棵无链接树上逐字节比较 `code_digest`（全量与 TASK-001 范围）与 `task_definitions_digest` 新旧值；
5. IR3-05 七组畸形输入 + `main()` 异常守卫；6+1 组实现回退演练（变红演练）验证新测试承重；
6. 副本模拟重绑 → PASS + 自测 32/32；真仓库应为 2 红 + 自测 2 红的待收尾状态；
7. 对照 changes/005 记载逐条核实。

遵守 1 CPU / 961MB：全部实验串行，无并行测试进程。

## 二、逐项结论

### (0) 冻结值 — 全部逐字一致

`--digest` = `65e2ef64…06f5`；`--task-digest` = `1f825e0a…b21d`（未变）；`--code-digest TASK-001` = `268fc33a…13c0`（与第五轮实现审查一致）；`--code-digest '*'` = `571babe1…d4a4`。真仓库门禁恰为 2 条预期失败：`SLC-001 ready审查缺失或过期`、`TASK-001 证据规约快照过期`（contract/integration 证据已按新 SPEC 重生成，仅 review-5.json 未重绑）；自测 32 项恰 2 失败（`test_baseline`、`test_task_status_evidence_note_change_keeps_digest_and_review`）——与委托方声明的待收尾状态完全一致。

### (1) IR4-03 闭合 — 攻击复现全部响亮失败

基线：副本模拟重绑（两处 spec_digest → 本次值）后门禁 PASS。逐项攻击（每次攻击后恢复基线）：

| # | 攻击 | 实测 |
|---|---|---|
| f1 | 范围内新增指向范围外的链接（services/api/escape.ts → 外部 evil.ts） | `code_digest`=None；门禁 `FAIL: 代码清单含符号链接，代码摘要不可信: services/api/escape.ts` + `缺当前代码证据`×3；`--code-digest TASK-001` exit 2、stdout 空、stderr 列路径 |
| f2 | 范围内真实源文件替换为范围外链接（fingerprint.ts）→（模拟重绑不可能：摘要恒 None）→ 改目标内容追加 `// escaped change after rebind` | 改目标前后 `code_digest` 均 None（`cat` 经链接实证生效源码已含恶意行，但摘要拒绝绑定）——第四轮"一次重绑后永久逃逸"通道确认关闭 |
| f3 | 悬空链接（services/api/dangling.ts → 不存在目标） | 同样 `符号链接` + `缺当前代码证据`×3（`is_file()`=False 亦不漏检，因走的是链接扫描而非文件清单） |
| f4 | 目录整体换成链接（services/api/src/db → 外部） | 响亮失败，路径列入报文 |
| f5 | include 根级文件换成链接（Makefile → 外部） | 响亮失败（`'*'` 根级 iterdir 扫描命中）；单测另覆盖悬空 package.json |
| f6 | 范围外链接（apps/android/Link.kt → 外部） | 同样全局拒绝——拒绝是全清单性的，不区分是否在本任务范围内 |
| f7 | 范围内互链（auth.ts → 同目录 fingerprint.ts，两文件均真实在范围内） | 拒绝——保守正确（链接目标在摘要时刻与验证时刻可能不同） |

### (2) 新逃逸路径探测 — 无静默放行；三项有意边界如实记录

| # | 探测 | 结果 | 定性 |
|---|---|---|---|
| e1 | 被排除组件自身为链接（services/api/node_modules → 外部目录） | `code_symlinks` 返回空集，两摘要逐字节不变，门禁 PASS | 有意边界（与 changes/005 明文一致；单测钉住） |
| e2 | 组件内部文件链接（node_modules/pkg/linked.ts → 外部；dist/e.ts 同） | 不进清单、不告警、摘要不变 | 同上 |
| e3 | .md 命名的链接指向真实 .ts（services/api/src/notes.md → evil.ts） | 不告警、不在清单——与真实 notes.md 同待遇 | IR4-04 排除面家族已知边界（内容本就不追踪） |
| e4 | 规约侧文件为链接（tools/check_specs.py → 外部） | 字节相同 → SPEC 不变（门禁绿）；目标被篡改 → SPEC 变化 → 3 条 `证据规约快照过期`、无崩溃 | 与记载"内容每次按字节入摘要，不存在逃逸"逐字相符 |
| e5 | 不存在的模式根创建为链接（scripts → 外部真实目录） | 被 `'*'` 根级扫描命中，全局响亮失败（审查员原预判"目录链接经 os.walk 深入不被告警"是错的——代码比预判更严） | ✅ |
| e6 | scripts → 悬空链接 | 同样命中 | ✅ |
| e7 | 硬链接（范围内部 hard.ts 硬链至仓外文件，经仓外路径改内容） | 非 `is_symlink`、不告警；摘要随内容变化（1164357b… → 731597a3…）——硬链接无法逃逸（摘要读实际字节） | ✅ |
| e8 | FIFO 符号链接 | 告警、`code_digest`=None、0.01s 无挂起（守卫先于 read_bytes，不会读阻塞设备） | ✅ |
| e9 | 自指目录链接（loopdir/self → ../loopdir/self） | 告警、0.01s 终止，无死循环 | ✅ |
| e10 | 检测不对称：*.md 命名的**目录**内放 .ts 链接（notes.md/evil.ts） | 不告警（walk 按 skipped 名剪枝），但文件**在**清单且内容入摘要（改目标 → 范围摘要变化） | 无逃逸，属检测面与清单面的不一致——记 IR5-03（info） |
| e11 | 排除规则滥用（如向 exclude_suffixes 加 '.ts'） | exclude_names/suffixes/prefixes 无结构钉住，但任何此类改动都改变清单 → 两摘要变化 → 证据作废 + snapshot-inputs.json 本身入 SPEC → 全量重绑 + 独立审查——滥用必然留下可审查痕迹，结构性无静默放行 | IR4-04 家族，维持现状（记 IR5-04） |
| e12 | required_source_roots 清空 / 键删除 | 清空 → `code_digest`=None 响亮；键删除 → KeyError，被 evidence() 的异常捕获转 `证据不可读`，门禁仍 FAIL 不崩 | ✅（且该文件入 SPEC，本就触发规约过期） |
| e13 | 范围写法 | `../`、`/etc`、`**`、大小写不符（`Services/api/`）、指向仓库的绝对路径 → 全部空范围 → None 响亮；`services/api`（无斜杠）≡ `services/api/` ≡ `./services/api/`；组合中混入 `../`、`zzz/nonexistent/` 等伪条目既不扩大也不破坏（词法匹配只认真实子集，仍等于官方摘要）；`a/../b` 形式按词法不归一化 → 空范围响亮（比旧 resolve() 语义更严；定义字段受 TASKDEF 摘要约束，改写法即触发就绪过期） | ✅ 无静默放行 |

### (3) 无链接树上新旧摘要逐字节相同 — 成立

`git show HEAD:tools/check_specs.py` 取旧实现，在真仓库与副本两棵树上分别加载新旧模块比较：全量 `571babe1…d4a4`、TASK-001 范围 `268fc33a…13c0`、任务定义 `1f825e0a…b21d`——**新旧逐字节相同**（两组树、三项摘要、六次对比全部 identical=True）。范围判定从 `resolve()` 改词法路径在无链接树上无任何摘要漂移，历史证据的 code_digest 语义连续。

### (4) IR3-05 闭合 — 全部响亮失败

| 输入 | 实测 |
|---|---|
| 任务对象未知键（hidden='unreviewed-content'） | `FAIL: TASK-001 任务对象含未知键 ['hidden']`，exit 1 |
| 顶层未知键（extra） | `FAIL: specs/tasks.json 顶层只能含 tasks，发现 ['extra', 'tasks']` |
| 缺定义字段（TASK-002 title；TASK-001 status） | `FAIL: TASK-002 缺任务定义字段 ['title']` / `['status']` |
| `[]` / `{}` | exit 1 `FAIL: 无法读取规约…`，无 Traceback |
| `{"tasks": {}}` / `{"tasks": [1]}` | exit 1 `FAIL: TASK 清单结构非法（必须是对象数组）`（index() 对全部清单生效，RQ 列表同样验证） |
| `not json` | exit 1 `FAIL: 无法读取规约: Expecting value…`，无 Traceback |
| `task_definitions_digest` 畸形容错 | `[1]`/`{}` → 跳过非对象/非字符串 id 条目，输出空定义摘要不崩溃；CLI `--task-digest` exit 0（容错本身记 IR5-02） |
| `main()` 未预料异常（snapshot-inputs.json 破坏为非法 JSON） | exit 1 `FAIL: 检查器异常（响亮失败）: JSONDecodeError…`，无 Traceback |

**残留**：`--digest`/`--task-digest`/`--code-digest` 参数路径不在 `try: validate()` 守卫内——`--digest` 遇损坏清单仍抛堆栈（exit 1 非零、不静默，但非约定 FAIL 格式）——记 IR5-01（low）。

### (5) 变红演练 — 新测试全部承重，无空转断言

| 演练（副本内删 guard） | 目标测试按其**自身断言**变红 | 附带 |
|---|---|---|
| D1 code_digest 符号链接守卫 | test_symlink_replacing_scoped_file_cannot_escape（assertIsNone 失败——词法路径下链接文件本会入摘要，正是守卫承压）；test_symlink_added_or_directory…（其 assertIsNone 同理） | 2 |
| D2 validate 符号链接报错块 | 两个符号链接测试（reject('符号链接') 路径） | 2 |
| D3 目录链接检测 | test_symlink_added_or_directory…（reject('services/api/src/db')） | 2 |
| D4 根级 `'*'` 扫描 | 同上（reject('package.json')） | 2 |
| D5 未知键白名单 | test_tasks_json_structure_is_pinned（reject('任务对象含未知键')） | 2 |
| D6 缺定义字段检查 | 同上（reject('缺任务定义字段')） | 2 |
| D7 组件过滤（code_symlinks 的 `n not in components`） | test_symlinks_inside_excluded_components_ignored（assertEqual(set()) 失败） | 2 |

说明：每次演练的"附带 2 红"恒为 `test_baseline` 与 `test_task_status_evidence_note…`——**设计使然**：tools/**/*.py 在规约快照内，改检查器即改 SPEC，夹具证据照定义过期。这正是规则 6/7 要求的行为，非测试缺陷。恢复基线后 32/32 OK。四个新测试各自由至少一个演练证明承重；既有 28 项承重性由前几轮审查覆盖，本轮未重复。

### (6) 副本模拟重绑与真实仓库待收尾状态

副本两处编辑（reviews/001-slice-readiness.json spec_digest → 本次值；evidence/task-001-review-5.json spec_digest → 本次值；TASKDEF 摘要未变无需改）→ 门禁 **PASS**（exit 0，双 SHA 与冻结值逐字一致）+ 自测 **32/32 OK**。真仓库维持 2 红 + 自测 2 红，恰为待收尾状态，与委托方声明一致。

### (7) changes/005 记载与事实一致性 — 相符

逐条核对：code_symlinks 实现与"被排除的组件/名字/后缀/前缀内部不进入"描述一致（e1/e2/e3 实证）；code_digest None 语义、词法范围、validate/CLI 报文与退出码逐字相符；IR3-05 各报文相符；"无符号链接的树上新旧摘要逐字节相同（TASK-001 范围摘要仍为 268fc33a…，全量 571babe1…，任务定义摘要不变）"经第 (3) 节逐字节比对成立；"规约快照文件若为链接，其内容每次按字节入摘要"经 e4 双向实证；测试名四个全部在位、28→32 计数正确；三处措辞 diff 与两条新规则语义一致；"影响的 RQ/INV/SLC/operationId/AC/TASK"核实为零（acceptance.json 28 条仍 specified、tasks.json 内容未改、TASKDEF 未变）。

## 三、findings

| ID | severity | blocking | status | evidence / 一句话 | 建议 |
|---|---|---|---|---|---|
| IR5-01 | low | 否 | open | `--digest` 等参数路径不受 `main()` 的 `try: validate()` 守卫：副本内损坏 snapshot-inputs.json 后 `--digest` exit 1 但输出 Traceback 而非 `FAIL:`（门禁路径不受影响，无静默放行） | 收尾批次顺手把整个 main 主体纳入守卫，或在参数路径同样输出 `FAIL: 检查器异常`；不阻塞重绑 |
| IR5-02 | info | 否 | open | 畸形 tasks.json 下 `--task-digest` exit 0 输出空/过滤后定义摘要（44136fa3… = sha256("{}")）——记载的"容错"属实，但仅看退出码的调用方可能误读为有效摘要 | 可考虑结构非法时 exit 2，或在文档注明"exit 0 不代表 tasks.json 结构合法"；门禁在同文件上必 FAIL，无绕过 |
| IR5-03 | info | 否 | open | 检测面与清单面不对称：skipped 名/后缀命名的**目录**（如 notes.md/）内的符号链接不被 code_symlinks 告警（walk 按名剪枝），但该文件在清单内且内容入摘要（副本实测改链接目标 → 范围摘要变化）——**无逃逸**，仅与"清单内符号链接即不可信"的全面性有出入 | 在边界说明中补一句，或让 walk 对 skipped 目录只剪枝不入清单对应面；非必须 |
| IR5-04 | info | 否 | open（登记为已知边界延续） | exclude_names/suffixes/prefixes 无结构钉住（组件名有）；但任何滥用都同时改变代码清单与 SPEC（snapshot-inputs.json 入规约快照）→ 证据全作废 + 重绑须独立审查，滥用必留痕 | 维持现状；与 IR4-04 同族，无需门禁改动 |

无其他发现。IR4-03/IR3-05 两项加固目标均闭合且响亮；未发现新的静默放行通道。

## 四、verdict

**rebind_ready**。两项加固经 25 项攻击/探测与 7 组变红演练验证：符号链接在全清单上响亮拒绝（含重绑后改目标、悬空、目录链接、根级文件、范围外、互链、FIFO、自指），旧逃逸通道永久关闭；词法范围在无链接树上与旧实现逐字节等价，TASK-001 范围摘要 `268fc33a…` 连续；tasks.json 结构固定对所有畸形输入响亮失败且无堆栈；新测试全部承重。重绑条件（同一批次内完成）：

1. `reviews/001-slice-readiness.json` 重绑到 SPEC `65e2ef64…` 与 TASKDEF `1f825e0a…`（后者未变），history 增记本轮；
2. review-6 证据出具（见 reviews/001-implementation-6.md，verdict ready）替换 tasks.json 对 review-5 的引用；contract/integration 证据已按新 SPEC 重生成且摘要/日志经本轮核实，无需再生成；
3. 重跑 `baseline-check` 证据（EV-SPEC-005），归档上一版，更新 README 计数（28→32 项检查器自测）；
4. 填写 changes/005"独立审查结论"与"当前文件快照及执行证据"两栏；IR5-01~04 顺带处理或登记（均可非阻断延后）。

## 五、审查者限制（未做什么）

- 只读审查：真实仓库仅写入本报告；未执行重绑、未生成任何证据；全部攻击/演练在 /tmp/fh-rev6 副本（tar 复制，node_modules 符号链接回真仓库）串行完成。
- 演练的"附带 2 红"为规约快照机制的**预期**行为，本轮以报文核实其成分，未逐项展开其余 24 项测试的重验（前几轮已覆盖且本轮未触及）。
- TOCTOU：`code_symlinks` 扫描与摘要读取之间存在理论竞态窗口（摘要时刻与验证时刻链接状态互换），文件级攻击模型内不可消除，未做并发利用实验；本机单 CPU 串行执行下风险更低。
- 符号链接/排除面边界仅在摘要与门禁层面实证，未构造端到端"逃逸 + 重过集成测试"利用链；自我认证旁路（IR3-07）仍在：能写文件者可伪造绑定正确摘要的记录，两个冻结值依赖外部一行命令核验。
- 未重新评审基线语义质量、完整 OpenAPI 合规、性能/真机行为；检查器自测非安全扫描。
- 审查期间并行性核查：审查结束前复算 git status 与四摘要均无变化（21:46 时点），本轮结论以该时点为准。

**最终 verdict：rebind_ready**

本轮复核冻结值：SPEC_SHA256=`65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5`，TASK_DEFINITIONS_SHA256=`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`（未变），TASK-001 范围 CODE=`268fc33a97699643ee4be4cf7c223fe722f56a188cfddcb74a0bcf25f54413c0`，全量 CODE=`571babe1f8449c65dff71f2d018b97c741341b9846c5d8e1cd0f7a157c0bd4a4`。
