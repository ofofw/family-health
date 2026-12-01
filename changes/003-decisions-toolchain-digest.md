# CHG 003 采纳首切片决策、锁定工具链、摘要排除运行态

变更ID与原因：CHG-003。用户回复“按建议来”，授权采纳上一轮明确列出的三项建议（DEC-004、DEC-006、DEC-008）；TASK-001 据此进入实现。实现前按切片要求锁定工具链（DEC-010）。续接时发现摘要设计使每次任务状态流转都作废就绪审查，依据 workflow.md 既有授权（“可细分依赖hash，但不能省略依赖”）作最小修订。同时处理 CHG-002 审查遗留的 IR2-01、IR2-03。

用户指令或工程依据：用户授权（三项决策）；AGENTS.md 规则 2（DEC-010、摘要修订为可逆工程选择）；workflow.md 摘要细分授权。

原行为与新行为：
- DEC-004 服务端语言、DEC-006 Android 最低版本、DEC-008 Kotlin+Compose：open/proposed → adopted（authority user）。DEC-003 云厂商、DEC-005 登录方式、DEC-007 有效期保持 open——用户授权范围仅限明确列出的三项，且云厂商取决于用户已有账号，不冒充采纳。
- 新增 DEC-010（adopted，engineering）：TypeScript 严格模式、Fastify 5、pg 8、node:test、ajv、npm；集成测试用 embedded-postgres（真实 PostgreSQL 二进制，TCP 连接，仅测试依赖）。先在沙箱实际启动并连接验证，再记录。
- 规约摘要：`spec_digest` 原先覆盖 specs/** 全部文件含 tasks.json。新：snapshot-inputs.json 增加 `operational_state: ["specs/tasks.json"]`，摘要排除且仅排除该文件；检查器要求该清单精确等于 `["specs/tasks.json"]`。任务定义（cases、required_evidence、allowed_paths、depends_on、blocking_decisions）仍由门禁按当前 tasks.json 结构化校验，不经摘要。
- AGENTS.md：IR2-01 “本次只允许规约建设”改为“只有切片 ready 且阻断决策已采纳的任务才能进入实现，范围限于 allowed_paths”；IR2-03 “近期变更记录”改为“编号最大的一份，若待填则向前读到最近一份完整记录”。
- slices/001、tasks.json、workflow.md、README.md 同步：TASK-001 blocked → in_progress（阻断决策 DEC-004、DEC-010 均已采纳）；TASK-002 blocked → planned（决策已采纳，但 depends_on TASK-001 未完成，不能开始）。

影响的RQ、INV、SLC、operationId、AC、TASK：不改变任何 RQ/INV/SLC/operationId/AC 的内容与期望。影响 TASK-001、TASK-002 的状态与说明；SLC-001 的技术前提文字；INV-012（证据分层）的摘要绑定规则细化。

是否改变共享/删除/费用/首版范围及已有授权依据：否。不涉及共享可见性、删除语义、付费或首版范围。DEC-006 附带前提：若目标设备低于 API 29 须重开。

数据迁移、兼容、异步任务与回退影响：无数据。摘要规则变化使旧摘要值失效一次（3ae958d1… → cd98fcbd… → 本次），需要重新绑定就绪记录并重跑证据。回退：删除 operational_state 并还原检查器与测试。

需要重验或失效的证据：就绪记录需重绑到本次 digest 并经独立审查；evidence/baseline-check.* 需重跑（检查器测试 21 → 26 项）；EV-SPEC-002 归档。新增 4 项检查器测试：任务状态变化不改摘要且审查不过期、运行态清单不能藏语义规约、清单缺失被拒、验收文件变化使审查过期（证明排除面足够窄）。另修正 1 项依赖真实工作区旧状态的测试为自包含（test_task_cannot_start_with_open_decision 原依赖 DEC-004 恰好 open）。

独立审查结论、遗留问题：
- 第一轮（claude-sonnet-5-5，digest 07d79afd…）：verdict **blocked**。IR3-01（阻断，已实证）：仅排除 tasks.json 会使任务定义弱化静默通过——审查者在临时副本上把 TASK-001.cases 缩为 [AC-001] 配伪造证据标 done、删除 TASK-002.depends_on 置 in_progress，门禁均放行。IR3-02：TASK-002 引用 SLC-005 的 AC-401 而无约定记载。IR3-03：DEC-010 的 embedded-postgres 验证声称无证据。IR3-04：slices.json implementation_status 与任务状态脱节且无人维护。授权边界（Q1）、状态流转与 IR2-01/03（Q3）核对通过。
- 修复 IR3-01：新增 `task_definitions_digest`——对每个任务的 title/slice/requirements/cases/allowed_paths/required_evidence/depends_on/blocking_decisions 规范化哈希，就绪审查记录同时绑定 `spec_digest` 与 `task_definitions_digest`；定义任一变化 → “任务定义已变化，就绪审查过期”，status/evidence/note 变化不作废。新增测试覆盖 5 种弱化（缩 cases、减证据层、改范围、改依赖、改阻断决策）均被拒且恢复后无残留错误；原状态变化测试扩展为 status+evidence+note 三项同时变化仍通过。
- IR3-02：TASK-002.note 与 slices/001 写明 AC-401 归属约定（SLC-005 用例由 TASK-002 提前执行，SLC-005 复用证据不重复声称）。IR3-03：新增 services/api/scripts/verify-toolchain.mjs，真实运行输出写入 evidence/toolchain-001.{json,log}（PostgreSQL 19.0 启动、TCP 连接、事务回滚、tsc 5.9.3），DEC-010 改为引用该证据。IR3-04：删除 slices.json 的 implementation_status 字段（无任何引用；任务状态以 tasks.json 为唯一权威）。
- 第二轮（claude-sonnet-5-5，digest 82fffdbb… / task-def 1f825e0a…）：verdict **rebind_ready**。IR3-01~04 逐条复核 resolved；攻击实验 12 种定义弱化/新增任务变体全部被“任务定义已变化，就绪审查过期”拒绝，运行态豁免面（status/evidence/note、数组重排）恰如设计；副本模拟重绑后 PASS + 26/26。新发现均非阻断：IR3-05 tasks.json 未知键不进摘要（延后至下一次 tools/specs 变更加键白名单）；IR3-06 文档计数与 README 证据陈旧（重绑同批修正）；IR3-07 自我认证属固有信任边界（缓解：冻结值入 history 与本记录）。

当前文件快照及执行证据：第一轮冻结 digest 07d79afd…。第二轮冻结并经审查的值——SPEC_SHA256=`82fffdbbb802567e5341940aae7e74301b7589ca37516d60c7626c12c92a44d9`，TASK_DEFINITIONS_SHA256=`1f825e0a2358f79e9e82ca3b2121b813f267d795039dada1f3979c42e988b21d`；就绪记录 reviews/001-slice-readiness.json 已重绑到这两个值（history 同时记载）。重绑后真实运行输出见 evidence/baseline-check.log（EV-SPEC-003）；EV-SPEC-002 归档为 evidence/baseline-check-002.*。工具链验证：evidence/toolchain-001.json。检查器自测 26 项。外部核验：`python3 tools/check_specs.py` 的两行 SHA 应与上面逐字相同。
