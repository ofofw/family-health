# TASK-013（SLC-007 服务端）第二轮独立审查：修订差异增量复核 + 五任务重绑核证（reviews/019）

- 所审提交：修订 **9e336f1**（`git diff --stat ced0f34..9e336f1` = 5 文件、+55/−5：members.ts +4、migrations.ts ±1 注释、slc007-accounts.test.mjs +50/−2、changes/011 §6 措辞、specs/tasks.json TASK-013 note 措辞）、证据 **fcd33ee**（HEAD；`git diff 9e336f1..fcd33ee -- services/api tests/integration` **为空**，只覆盖证据四件套 + evidence/README.md 登记段 + TASK-013 note）。审查开始时主仓 HEAD=fcd33ee、工作区干净。
- 审查日期：2026-12-21（+08:00）。审查员：独立审查子代理（claude-sonnet-5-5），独立于实现代理，与第一轮（reviews/018）独立成文、独立重算。
- 操作日志：evidence/slc007-implementation-review-2.log（全部命令、退出码、三组变异补丁与红绿、清理证据）。
- 环境：Linux x86_64，1 CPU（全程串行）；Node v24.22.3（/opt/node-v24.22.3-linux-x64）；PostgreSQL 19.0（embedded-postgres，仅测试）。全部运行、门禁、摘要与三组变异在一次性克隆 /tmp/fh-review-t13b @ fcd33ee 实算（check_specs.py 取克隆自身）；ced0f34 对照摘要用一次性临时 worktree 实算后即删；**克隆已删除**；主仓只做只读命令；/tmp/fh-draft 与 /tmp/fh-clean-t013 未触碰。

## 结论先行

**verdict: ready**，阻断项 **0**。修订差异逐项复核全部成立：IR13I-01/02/04/05 的修法正确且由三组变异（3/3、1/1、1/1）在预言的验收断言上变红证伪；IR13I-03 的代码侧与记录侧措辞已订正，规约侧一处 info 级措辞**有意**留待下次触碰规约（处置恰当，登记口径见第七节）。证据 fcd33ee 的三项摘要、门禁、日志与 note 逐项复核一致；五个服务端任务的重绑前提（变化恰为 4321cab+9e336f1、回归用例零改动且全绿）成立。

verdict: ready
blocking: 0
findings: 修订五项中四项经变异证伪闭环（m-A 3/3 红、m-B 红、m-C 红）、证据与门禁逐字节复核一致、重绑前提成立；新发现仅 1 项 info（IR13J-01：claimIdempotency 的 `set local lock_timeout='3s'` 事务级溢出到后续咨询锁等待，病态争用时 503 而非 409，单家庭规模不可达，createFamily 同款为既有形态）。
rebind: TASK-001 rebind_ready；TASK-003 rebind_ready；TASK-004 rebind_ready；TASK-009 rebind_ready；TASK-010 rebind_ready
IR13I-01: fixed；IR13I-02: fixed；IR13I-03: open；IR13I-04: fixed；IR13I-05: fixed

三项摘要（克隆实算，克隆用克隆自己的 tools/check_specs.py）：

| 项 | 实算值 | 比对 |
| --- | --- | --- |
| SPEC `--digest` | `629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52` | ＝两份证据 JSON 的 spec_digest ＝申报值 ✔；ced0f34 临时 worktree 实算同值（修订未触碰规约快照）✔ |
| TASKDEF `--task-digest` | `5052f5038eb6c49f26ac285115d320664971e3987a0db96b5100c50662009f44` | ＝收口申报值 ✔；ced0f34 同值（9e336f1 只改 note，按 `test_task_status_evidence_note_change_keeps_digest_and_review` 的既定口径摘要不变）✔ |
| CODE `--code-digest TASK-013` | `dee8247284e3f5127b9bf9f92add5bad6c22862a06e96ab4c83ee4afb7313492` | ＝两份证据 JSON 的 code_digest ✔；ced0f34 实算 a45b52f2…（修订前旧值）→ 换绑 dee82472… 正确 ✔ |

门禁（克隆实算 `python3 tools/check_specs.py`，exit=1 仅因下列项）：**恰 88 条 FAIL = 58 条「证据规约快照过期」+ 30 条「缺当前代码证据」，无其他任何错误行**。逐条归属与第一轮口径完全一致：58 = TASK-001/003/004/009/010 各 6 + TASK-002/005/006/007/008/011/012 各 4（6 = 证据记录数 ×2，IR10A-01 记录过的重复行翻倍）；30 = **恰** TASK-001/003/004/009/010 各 6——services/api + tests/integration 的 allowed_paths 恰为这五个任务加 TASK-013 本身，Android 七任务范围零改动。

## 一、修订差异逐项复核（`git diff ced0f34..9e336f1`）

### 1. IR13I-01：addMember 事务内 `lockFor(client, LOCK_FAMILY)`（members.ts:84）

- **(a) 串行化成立**：锁在 `withTransaction` 内、幂等声明（claimIdempotency）之后、三个 409 判定（memberByPhone / pendingInviteByPhone / 合计数 `listMembersAndInvites` ≥200）与两处插入（upsertActiveMember / insertInvite）之前；计数判定与插入被同一事务持有 `pg_advisory_xact_lock(hashtext('slc007:family'))` 串行化，与 createFamily（routes.ts:71，同一把锁、同样在幂等重放之后）互斥。
- **(b) 顺序语义不变**：处理器顺序仍为 401（onRequest）→ 404/403（requireAdmin）→ 幂等键/手机号 422 → claimIdempotency → **重放直接返回（在加锁之前，重放路径不取锁）** → 加锁 → 409 → 2xx。同键并发的第二笔阻塞在 idempotency_keys 的唯一索引插入上（claimIdempotency `on conflict do nothing` + 等待首笔提交后读到 completed 行回放），不阻塞在 LOCK_FAMILY 上，无死锁（见 c）。变异后计数窗口的越界被 AC-722 捕获（见下），加锁后同断言全绿。
- **(c) 锁交互无死锁**：取锁清单——registerAccount 取 LOCK_REGISTER（唯一取锁处，accounts.ts:64）；createFamily 取 LOCK_FAMILY（routes.ts:71）；addMember 取 LOCK_FAMILY（members.ts:84，本修订新增）；removeMember / resetMemberPassword / changePassword / logout / listMembers / 其余业务操作**不取任何咨询锁**。每个事务至多持有一把咨询锁，两把锁之间不存在「持锁等锁」链；行级等待只有唯一索引插入（idempotency_keys、member_invites 部分唯一索引、accounts.phone），持有方（首笔事务）只向前提交、不反向等待等待方。跨 register 的剩余竞态由计数中性闭合：注册要么建首个账号（无家庭成员资格写入），要么恰好消耗一个待注册项（invite→member，成员+待注册**合计不变**）——register 从不增大该合计，200 上限的唯一增大路径就是 addMember 自身，已被锁串行化。
- **(d) 代价可接受**：单实例、一家人规模；临界区是几条索引查询（毫秒级）；每次 addMember 多一次 `select pg_advisory_xact_lock` 往返；克隆实测 AC-722（含 197 次逐个添加 + 并发块）2797ms，与登记日志 2881ms 同量级。
- **变异 m-A（AC-722 并发断言证伪）**：删掉该行 → 重建 → slc007 连跑 **3 次：3/3 红，全部红在 AC-722 @ slc007-accounts.test.mjs:592 `deepEqual`：实际 `[201,201,201]` ≠ 期望 `[201,201,409]`**（18/19，其余项不受影响）；与主代理工作树实测 5/5 次 [201,201,201] 一致。还原 → 重建 → git status 干净 → slc007 19/19 绿。断言可证伪且红点即预言；合计 200 与手机号两两不同（`new Set(after3.map(x=>x.phone)).size === 200`）断言在加锁后同用例内成立。

### 2. AC-704 新增 IP 维度断言（slc007-accounts.test.mjs）

- **真实并发行使与计数核算**：6 个未注册手机号（13700000000~13700000005）× 各恰 5 次 = 30 次 401，全部带 `x-forwarded-for: 203.0.113.7`；每手机号恰触阈值 5 不越过（第 5 次失败先判 `limited`（4<5）再记账），故 30 次全 401、无一 429——`assert.equal(failures, 30)` 可证伪。第 31 次（13700000009，同 IP）→ 429 RATE_LIMITED + Retry-After ∈ [1,600]；**该手机号此前零失败**，证明拦截纯由 IP 计数触发。换 IP 203.0.113.8 → 401；`h.advance(10min+1)` 后同 IP/手机号 → 401。
- **用例内与用例间无串扰（逐次核算）**：AC-704 开头 freshAdmin→resetAll 清零限流。此前累计：A 手机号 5 次失败记入 `phone:138…001` 与 **默认来源** `ip:127.0.0.1`（无 XFF 头时 req.ip = socket 地址，见 §2 走读）；C 登录成功与 recovered 200 不记账、429 不记账（limiter.record 只挂在 401/403）。**「5+30=35>30」的情形不会发生**：30 次失败全部来自 XFF 203.0.113.7，记账进 `ip:203.0.113.7`，默认来源在此之后只新增 `ip:203.0.113.8` 的 1 次（换 IP 401 那次）——默认来源全程最高 5（加拨钟后清零），远低于 30；且「C 同 IP 200」「recovered 200」两条既有断言按时间顺序都发生在 30 次失败**之前**，无时序依赖被新增断言破坏。用例间：AC-704 结束时 `ip:203.0.113.7` 只剩拨钟后最后一次 401 的 1 次记账，AC-705 起始 resetAll 再清零。liveSessions=4 核算正确（A 注册、C 注册、C 登录、recovered 登录各一；30+2 次失败与 2 次 429 均不签发）。
- **trustProxy 归因走读（克隆 node_modules）**：harness `startHarness` 默认 `trustProxy=true` → buildApp → `Fastify({ trustProxy })`；fastify `buildRequestWithTrustProxy` 的 `req.ip = proxyAddr.all(raw, proxyFn)` 的**最后一项**；`@fastify/forwarded` 返回 `[socketAddr, ...XFF 自右向左]`（无头时恰 `[socketAddr]`），`@fastify/proxy-addr` 在 trust 全真时不截断 → req.ip = XFF 首项，与 DEC-034「来源 IP 取 X-Forwarded-For 首项」一致，且 AC-704 的归因断言（203.0.113.7 被限、203.0.113.8 不受限、无头的 127.0.0.1 独立计数）在生产同一条代码路径上运行。
- **变异 m-B**：`limited()` 去掉 IP 分支 → 重建 → slc007 exit=1，18/19，红在 AC-704 @ :197 `ok(byIp, 429)`：实际 401 ≠ 429（第 31 次未被拦）。还原 → 绿。与主代理实测一致。

### 3. AC-709 新增 logout 放行断言

- 新块：管理员对 M 二次重置 → `lin-shi-mi-ma-2` 登录 200、mustChangePassword=true → `DELETE /accounts/session` 200 → 同令牌再删 401 → 再登录 200、**mustChangePassword 仍 true**（登出不清须改密标记，只有 changePassword 清）——把放行三入口的最后一个（logout）从「清单钉死」升级为运行时 positive 断言，且断言了「登出不改变密码状态」这半句语义。
- **不与后续断言冲突**：块的每一步只动 M 的会话与密码；管理员令牌（admin.token）全程未受影响（revokeAllSessions 按 M 的 accountId），随后的「管理员对自己重置 422 [{accountId,invalid}]」与「A 登录 200」（A 密码仍是夹具默认值）照常成立——克隆绿跑证实。限流核算：用例内 401 失败 ≤2 次，远低于阈值。
- **变异 m-C**：PASSWORD_CHANGE_ROUTES 去掉 `'DELETE /accounts/session'` → slc007 exit=1，18/19，红在 AC-709 @ :378：`DELETE /accounts/session` 得 403 PASSWORD_CHANGE_REQUIRED，且 harness 契约校验先报「契约外状态码」（logout 未声明 403）——放行清单由 contract.test 的逐项 deepEqual 与运行时用例双向钉住，只跑 slc007 即可证伪。还原 → 绿。

### 4. AC-724 去重与措辞订正（IR13I-03）

- `!r.text.includes('mi-ma-0001')` 重复两遍 → 一遍（外观冗余消除，断言语义不变）。
- migrations.ts v6 注释改为「只增列（手机号/称呼/密码哈希可空，须改密标记为非空带默认值 false）」——与实际 DDL（`phone/display_name/password_hash text` 可空 + `must_change_password boolean not null default false` + phone 部分唯一索引）逐字相符。
- changes/011 §6 同步改为「手机号、称呼、密码哈希可空；须改密标记非空、默认 false——IR13I-03 订正措辞」；TASK-013 note 同步为「迁移只增表与列（含带默认值的非空列）」。三处订正互相一致、与事实一致。
- **specs/slices/007-accounts-and-direct-entry.md:55 的「迁移（只增表与可空列）」有意未改——处置恰当**：该句是 info 级描述性措辞，语义无歧义（既有行读 false、迁移加性、无行为差异）；改动它必然更换规约摘要 629fbf17…，牵动两份 TASK-013 证据与 SLC-001/002/006/007 四份就绪记录全部换绑、集成 88 条重跑——收益（一句描述）远小于代价（全量重取证）。登记口径建议见第七节。

## 二、证据复核（fcd33ee）

- **diff 隔离**：`git diff 9e336f1..fcd33ee -- services/api tests/integration` 为空 → 证据运行对象与所审代码一致；fcd33ee 只覆盖 task-013 四件套、evidence/README.md 登记段、TASK-013 note。
- **两份 JSON**：required 字段（id/layer/task/spec_digest/code_digest/cases/command/exit_code/output_path/timestamp/environment/note）齐全，exit_code=0，时区 +08:00；cases 恰 19 条与 slc007 测试逐条同名对应；spec_digest/code_digest 与克隆实算逐字节一致；environment 写明干净检出 /tmp/fh-clean-t013 @ 9e336f1、npm ci ×2、构建生成物逐字节未变（与克隆行为相同）。
- **日志**：md5（contract 1a63a759…、integration 36a5ba0c…）实测与 note 申报一致；contract 5/5（含生成物新鲜度 sourceSha256=940879b2…，与克隆构建输出一致）；integration 88 ✔ / 0 ✖、duration 154394ms，文件组成为 slc001 15 + slc002 12 + slc002-review 16 + slc007 19 + slc006-* 8/6/6/4/2。
- **时间戳**：contract JSON 23:29:23、integration JSON 23:31:58；integration 日志内 PG 首「ready」23:29:26.154、末「shut down」23:31:53.400——登记时刻与运行内时间自洽（登记与下一命令启动交错约 3 秒）；第一轮证据（21:59:03 / 21:59:06.054）呈**同一形态**，属既有登记惯例，不构成新问题。
- **note 新增陈述与事实相符**：三组变异的申报结果（AC-722 红 [201,201,201]、AC-704 红第 31 次 401、AC-709 红登出 403）与我在克隆里的复现逐字一致，且如实标注「主代理，工作树内，未入库」；「未覆盖」清单（多实例限流、真实反代链路、2–3 笔并发规模、会话数上限 IR7R-07 open）与事实相符。
- **evidence/README.md 登记段**与 JSON/note/审查状态一致（绑 dee82472…、覆盖 @4321cab 旧记录、第二轮审查待出）。**TASK-013 note** 的新增段（修订内容、修订前三笔并发实测三个 201、两层证据重新绑定）逐句与事实相符。

## 三、回归（克隆实算）

- slc007 单文件（变异前）：**19/19**，exit 0，24655ms。
- 全量一次：`npm run test:integration` → **88/88**，exit 0，184597ms（登记日志 154394ms，同量级；1 CPU 波动内）。
- 三组变异后还原 → 重建 → slc007 复跑 **19/19** 绿（绿→红→绿闭环）；克隆 git status 全程干净（除补丁中的目标文件）。

## 四、重绑核证（延续 reviews/018 第八节）

1. **变化范围**：`git log d20a811..fcd33ee -- services/api tests/integration` **恰两个提交 4321cab + 9e336f1**（9e336f1..fcd33ee 对这些路径为空）；`git diff --stat d20a811..fcd33ee -- …` = 23 文件 +14571/−442，与第一轮 `51e9143..4321cab` 完全一致，修订只叠加 +53/−3。
2. **修订不波及五任务用例**：4321cab..9e336f1 触及的三个文件 = members.ts（+4：导入 2 行、注释、lockFor 调用——只影响 addMember，属 TASK-013 自己的 AC-722 域）、migrations.ts（±1 注释，无行为）、slc007-accounts.test.mjs（+50/−2）；**回归测试文件（slc001/slc002/slc002-review/slc006-*/harness/contract.test）零改动**（grep 过滤计数 = 0）。代码摘要由 1e105241… → a45b52f2… → dee82472… 的两次变化全部来自上述三个文件，allowed_paths 核对（services/api + tests/integration 恰为 TASK-001/003/004/009/010/013）与门禁 30 条归属互相印证。
3. **回归用例全绿**：五任务的回归（slc001 15、slc002 12、slc002-review 16、slc006-* 8/6/6/4/2）在登记的同一次干净检出运行（evidence/task-013-integration.log，88/88）全部通过，且我在克隆同口径重跑 88/88 复现——重取时按原口径直接换绑即可，无期望需要调整。
4. **结论行**：rebind: TASK-001 rebind_ready；TASK-003 rebind_ready；TASK-004 rebind_ready；TASK-009 rebind_ready；TASK-010 rebind_ready（收口时在干净检出统一重取 contract/integration、按 reviews/018 §8 同款逐文件波及说明换绑审查记录；当前门禁 88 条与登记预期恰合）。

## 五、发现清单

新发现（IR13J）：

| ID | severity | blocking | status | file:line | 问题与证据 | 建议修法 |
| --- | --- | --- | --- | --- | --- | --- |
| IR13J-01 | info | 否 | open | services/api/src/db/repository.ts:131；src/http/members.ts:84；src/http/routes.ts:71 | `set local lock_timeout='3s'` 是**事务级**设置：createFamily 与 addMember 的 `pg_advisory_xact_lock` 等待继承了 3 秒上限（该设置在 claimIdempotency 里对整个事务生效）；锁被持超 3 秒时等待方收到 55P03，lockFor 位于 claimIdempotency 的 try/catch 之外 → 未映射为 ApiError → 503 SERVICE_UNAVAILABLE（而非 409/429）。registerAccount 的 LOCK_REGISTER 等待则**无** timeout（无 claimIdempotency 前置），两条路径口径不一。均为病态争用才可达（临界区毫秒级；AC-720/722 稳定通过），createFamily 同款是 4321cab 既有形态，本修订只是同模式延伸，不构成回归 | 记入台账：未来触碰并发/健壮性时统一——要么在 lockFor 处显式 `set local lock_timeout` 并把 55P03 映射为明确错误码，要么去掉继承（依赖默认无限等待）。当前单家庭规模下不必动 |

评估后不构成发现的点（留痕备查）：AC-704 新块的「5+30=35>30」疑虑经逐次核算不成立（30 次失败记账在 XFF 源，默认来源最高 5；既有 200 断言全部发生在新增块之前，见第一节 2）；fastify req.ip 取 XFF 首项由 node_modules 三层源码走读证实；AC-722 的 `slice(-2)` 腾名额逻辑经计数核算正确（198 = admin+B+C+195 invites）；修订前后 `pino` 日志形状、harness 契约校验、`h.resetAll` 清限流口径均未变；contract evidence 时间戳与下一运行首行 PG 日志的约 3 秒交错与第一轮证据形态相同，属登记惯例。

IR13I 复核状态：

| ID | status | 依据 |
| --- | --- | --- |
| IR13I-01 | **fixed** | addMember 事务内、幂等声明后、三判定前取 LOCK_FAMILY（members.ts:84）；与 createFamily 同锁串行化；register 计数中性闭合残余竞态（第一节 1）；变异 m-A 3/3 红在预言断言、还原后绿；integration note 的错误归因已随重写订正 |
| IR13I-02 | **fixed** | AC-704 新增 30 次跨手机号 XFF 归因失败 → 429、异 IP 不受限、窗口恢复（第一节 2）；变异 m-B 红在 429 断言；IP 变异已纳入本轮强度验证 |
| IR13I-03 | **open**（收窄为规约侧一句） | migrations.ts 注释、changes/011 §6、TASK-013 note 三处已订正且与 DDL 相符；**specs/slices/007-accounts-and-direct-entry.md:55「迁移（只增表与可空列）」有意未改**——改它即换 SPEC 摘要、牵动两份证据 + 四份就绪记录换绑与 88 条重跑，info 级收益不抵代价，留待下次触碰规约（登记口径见第七节） |
| IR13I-04 | **fixed**（集成层） | AC-704 显式发送 X-Forwarded-For 并断言归因（203.0.113.7 限 / 203.0.113.8 不限 / 无头 127.0.0.1 独立），trustProxy 链路经源码走读证实；「真实 nginx 后」残余属部署核对单事项（DEC-034/README 告诫已写明），非集成层缺口 |
| IR13I-05 | **fixed** | AC-724 重复断言已去重；AC-709 补 logout 放行运行时断言（200→401、须改密标记不清），变异 m-C 红在登出 403 证伪 |

## 六、局限（未做的事）

- 未测多实例部署（DEC-034 单实例内存计数）、未在真实反向代理后验证 XFF（集成层已行使归因逻辑，nginx 覆盖头的运维告诫仍靠部署核对单）。
- AC-722 的并发断言真实并行（Promise.all 三笔、无锁下 3/3 越界实证），但变异「假绿」在理论上存在（无锁时若首笔恰在他人计数读取前提交，可能仍得 [201,201,409]）——8 次独立实测（主代理 5 + 本轮 3）无一假绿；这不是产品或测试缺陷，是变异试验本身的时序性质。
- 全量集成只跑一次（任务口径上限）；变异只做指定的三组。
- IR13J-01 的 503 行为是代码走读结论，未构造 >3 秒持锁的复现实验（单家庭规模下不可达）。
- 未测 Android 客户端（TASK-014/015）；AC 状态保持 specified。
- 用户原话仅与 DEC-029~033 文本互证，未读会话线程（延续前几轮口径）。

## 七、IR13I-03 处置评估与登记口径建议

**评估：维持「随下次触碰规约一并订正」恰当，不应随本批改。** 利：规约文本立即准确。弊：specs/slices/007 任何字节变化都更换规约摘要 629fbf17…，届时 TASK-013 两份证据、SLC-001/002/006/007 四份就绪记录全部「就绪审查过期」，需要重跑集成 88 条并逐一换绑——为一句 info 级描述（语义无歧义、行为无差异）付出全量重取证，违背「范围外改动不作废证据」的成本口径；且 TASK-013 尚在 in_progress，收口重绑本就要做一轮，届时若 TASK-014/015 或其他任务必然要动 specs，顺路订正的边际成本为零。
**建议登记口径**：在 reviews/019 本节登记如下台账项（本报告即载体，符合「就绪记录 findings 留 open」的 IR7R-07 先例），并在下次任何触碰 specs/ 的变更记录（templates/change.md）§7 里引用一句：
「IR13I-03（open，info）：specs/slices/007-accounts-and-direct-entry.md 任务清单行『迁移（只增表与可空列）』应为『迁移（只增表与列，含带默认值的非空列）』；下次触碰 specs/ 的批次随该批订正并按门禁重取/换绑受影响证据；changes/011 §6 与 migrations.ts 注释已在 9e336f1 订正。」

## 八、结论

TASK-013 的修订（9e336f1）与证据重登记（fcd33ee）经独立复算与变异验证**成立**：五项发现中四项修复到位并由三组变异（m-A 3/3、m-B、m-C）在预言的验收断言上变红证伪，绿→红→绿闭环；IR13I-03 的三处订正与事实一致、规约侧一句的留待处置恰当且已给出登记口径；三项摘要与两份证据逐字节一致；门禁恰 88 条已知项（58+30，逐条归属清楚）；契约 5/5、slc007 19/19、全量 88/88 独立复现；重绑前提（服务路径变化恰为 4321cab+9e336f1、回归用例零改动且同次运行全绿）成立。**用户升级判断（AGENTS.md 第 2 条）：无需**——新发现 IR13J-01 为 info 级既有形态延伸，单家庭规模不可达。阻断 0，verdict: **ready**——TASK-013 可进入收口：统一重取五个服务端任务证据、按第四节口径换绑，IR13I-03 台账项随下次触碰 specs/ 订正。
