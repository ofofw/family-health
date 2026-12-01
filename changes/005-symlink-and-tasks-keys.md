# CHG 005 代码清单拒绝符号链接、固定任务运行态结构

变更ID与原因：CHG-005。CHG-004 就绪审查（`reviews/001-slice-readiness-4.md`）实证 IR4-03：范围内文件换成指向范围外的符号链接后，`resolve()` 使其逃出范围摘要，一次重绑后改目标内容不再作废；目录整体换成链接时文件从清单消失，同样不再被追踪。另 IR3-05（CHG-003 遗留）：`specs/tasks.json` 的未知键对规约摘要、任务定义摘要与门禁均不可见，可携带未申报内容。两项都在 `tools/check_specs.py`，合并为一批加固，只需一轮独立审查；在 TASK-002 开工前完成，使后续证据绑定在稳定的规约上。

用户指令或工程依据：审查建议（IR4-03“登记 + 下批加固”；IR3-05 原定“下一次触及 tools/ 的变更”，CHG-004 时因规约已冻结并完成审查而第二次延后，已记录于就绪记录）；AGENTS.md 规则 6（规约改变须记录、旧证据失效）、规则 7。

原行为与新行为：
- `tools/check_specs.py` 新增 `code_symlinks(root)`：遍历代码清单 include 覆盖的目录树（`os.walk(followlinks=False)`，被排除的组件/名字/后缀/前缀内部不进入），收集文件与目录符号链接。
- `code_digest(root, scope)`：清单内存在符号链接时返回 None（不能支撑完成）；范围判定由 `(root/p).resolve()` + `p.resolve()` 改为仓库内**词法路径** `p.relative_to(root).is_relative_to(Path(p))`，不再解析链接。无符号链接的树上新旧摘要逐字节相同（TASK-001 范围摘要仍为 `268fc33a…`，全量 `571babe1…`，任务定义摘要不变）。
- `validate()`：清单含符号链接时输出 `代码清单含符号链接，代码摘要不可信: <路径>`，同时各已完成任务报 `缺当前代码证据`；CLI `--code-digest TASK-ID` 在此情形输出路径到 stderr 并 exit 2。
- IR3-05：`specs/tasks.json` 顶层只能含 `tasks`；任务对象只能含定义字段（8 个）+ `id`/`status`/`evidence`/`note`，未知键报 `任务对象含未知键`；缺定义字段报 `缺任务定义字段`。`index()` 对非对象数组报 `清单结构非法` 而非崩溃；`task_definitions_digest` 与 CLI 对畸形任务条目容错；`main()` 对未预料异常输出 `FAIL: 检查器异常` 并 exit 1，不以堆栈代替结论。
- 边界（有意为之）：被排除组件（`node_modules`、`dist`、`build`、`.gradle` 等）内部或其自身的符号链接不进清单，不算逃逸；规约快照文件（`specs/**`、`AGENTS.md`、`tools/**/*.py`）若为链接，其内容每次按字节入摘要，不存在“逃出后不再追踪”的问题，未另设限制。
- `tools/tests/test_check_specs.py`：新增 `test_symlink_replacing_scoped_file_cannot_escape`（f2，含重绑后改目标内容、CLI exit 2）、`test_symlink_added_or_directory_link_rejected_globally`（f1、目录链接、悬空链接、范围外链接同样拒绝）、`test_symlinks_inside_excluded_components_ignored`、`test_tasks_json_structure_is_pinned`（任务级/顶层未知键、缺定义字段、五种畸形输入走 CLI 不出堆栈）；28 → 32 项。
- `AGENTS.md` 规则 7、`specs/workflow.md`、`evidence/README.md`：同步上述两条规则。

影响的RQ、INV、SLC、operationId、AC、TASK：不改变任何 RQ/INV/SLC/operationId/AC 的期望与状态（AC-001~014 仍为 specified）；不改变任务定义（TASKDEF 摘要 `1f825e0a…` 不变）；`specs/tasks.json` 内容未改。

是否改变共享/删除/费用/首版范围及已有授权依据：否。

数据迁移、兼容、异步任务与回退影响：无数据、无迁移。规约摘要变化一次（`1725eccf…` → 本次值）；代码摘要与任务定义摘要不变。回退 = 恢复 `tools/check_specs.py`、测试与三处措辞并重新重绑。

需要重验或失效的证据：
- `reviews/001-slice-readiness.json`：重绑到本次 SPEC 与（未变的）TASKDEF 摘要，经独立审查。
- `evidence/task-001-{contract,integration}.json`：规约快照过期 → 同名重生成（代码未变，范围摘要仍为 `268fc33a…`）。
- `evidence/task-001-review-5.json`：规约快照过期 → 由第六轮复核（核实本次规约变化不影响 TASK-001 的契约与实现）出具 review-6 并替换引用；review-5 原样保留仅追溯。
- `evidence/baseline-check.*`：重跑（EV-SPEC-005）；上一版归档为 baseline-check-004。

独立审查结论、遗留问题：
- 就绪重绑审查（claude-sonnet-5-5，跨供应商，`reviews/001-slice-readiness-5.md`）：verdict **rebind_ready**。四项冻结值逐字一致。IR4-03 闭合：f1/f2/f3 复现 + 目录链接、根级文件链接、悬空、范围外、范围内互链共 8 项全部响亮失败（`code_digest`=None、validate 报“符号链接”+“缺当前代码证据”×3、CLI exit 2）；重绑后改链接目标内容摘要恒为 None，第四轮的永久逃逸通道关闭。17 项新逃逸探测无静默放行：硬链接内容照绑、FIFO/自指链接无挂起、`../`/绝对路径/通配符/大小写范围写法均空范围响亮、伪条目混入既不扩大也不破坏。无链接树上新旧摘要逐字节相同（两棵树 × 三项摘要）。IR3-05 闭合：两级未知键、缺定义字段、5 种畸形输入 CLI 均 exit 1 + `FAIL:` 无 Traceback。变红演练 7/7 新测试承重；副本模拟重绑后 PASS + 32/32。
- TASK-001 第六轮复核（同一位审查员，`reviews/001-implementation-6.md`）：verdict **ready**。`git diff b6af126 -- services tests specs/contracts` 为空且无未跟踪文件；两份证据已绑新 SPEC、code_digest 仍 `268fc33a…`、log/sha256 链自洽；副本 `npm test` build + 4/4 + 14/14 全绿；新门禁规则对现行树零触发。
- 遗留（均非阻断）：**IR5-01（low）** `--digest` 等参数路径不在 `main()` 守卫内，损坏清单时输出 Traceback 而非 `FAIL:`（exit 1 非零、不静默）——排入下一次 tools/ 变更；IR5-02（info）畸形 tasks.json 下 `--task-digest` exit 0；IR5-03（info）被排除名/后缀命名的目录内链接不告警但文件在清单、无逃逸；IR5-04（info，IR4-04 同族）排除面无结构钉住，滥用必留痕，维持现状。审查员未做：实际重绑、TOCTOU 并发利用、端到端“逃逸 + 重过集成测试”利用链（见 `reviews/001-slice-readiness.json` limitations）。
- 主代理委托前的自检：在 /tmp 副本做 M1–M7 变红演练（去守卫/去根级扫描/去白名单/去缺字段检查/去目录链接检测/去 validate 报错）均使对应新测试变红；M7（进入链接目录）不变红——`os.walk(followlinks=False)` 本就不进入，冗余条件已删除。自检中抓到一处真实缺陷：include 根级模式 `*` 被当成字面路径 `repo/*` 而未扫描，悬空的根级 `package.json` 链接漏报；修正后由 `test_symlink_added_or_directory_link_rejected_globally` 钉住。

当前文件快照及执行证据：冻结并经独立审查的值——SPEC_SHA256=`65e2ef64517d58d2731586a19174dbee2fb96d5aea8c66710f4c3e9af36506f5`，TASK_DEFINITIONS_SHA256=`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`（未变），TASK-001 范围代码摘要=`268fc33a97699643ee4be4cf7c223fe722f56a188cfddcb74a0bcf25f54413c0`、全量代码摘要=`571babe1f8449c65dff71f2d018b97c741341b9846c5d8e1cd0f7a157c0bd4a4`（均与 CHG-004 相同：代码未变，无链接树上新旧算法等价）。
本变更触及文件：`tools/check_specs.py`、`tools/tests/test_check_specs.py`、`AGENTS.md`（规则 7 两句）、`specs/workflow.md`（一段）、`evidence/README.md`、本文件。
证据：`evidence/task-001-{contract,integration}.{json,log}` 按新 SPEC 重生成（4/4、14/14，生成于 2026-12-01T21:26 +08:00，code_digest 不变）；`task-001-review-6.{json,log}`（ready，被 TASK-001 引用；review-5 原样保留仅追溯）；`baseline-check-004.*` 归档、`baseline-check.*` 重跑（EV-SPEC-005：PASS + 32/32，2026-12-01T21:51 +08:00）；`reviews/001-slice-readiness-5.md`、`reviews/001-implementation-6.md`；`reviews/001-slice-readiness.json` 重绑（history 追加 CHG-005，IR4-03/IR3-05 resolved，IR5-01~04 open 非阻断，limitations 追加）；`specs/tasks.json` 仅运行态字段（TASK-001 evidence 指向 review-6、note 更新）。
执行记录（+08:00，以文件 mtime 为准）：检查器、测试与三处措辞改动完成于 21:24–21:25（本机自测 28→32，夹具两项因规约摘要变化暂红属预期；期间自查抓到根级 `*` 漏扫缺陷并修正）；契约/集成证据重生成 21:26；独立审查（就绪第五轮 + 实现第六轮，同一位审查员串行）21:27–21:48，报告 mtime 21:47/21:48；重绑、README、baseline-check 21:51。命令：`cd services/api && npm run build && npm run test:contract && npm run test:integration` → 4/4 + 14/14；`python3 tools/check_specs.py` → PASS；`python3 -m unittest tools/tests/test_check_specs.py` → 32/32。
