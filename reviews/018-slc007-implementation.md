# TASK-013「服务端：账号、会话与成员管理」（SLC-007）实现独立审查（reviews/018）

- 所审提交：代码 **4321cab**（`git diff --stat 51e9143..4321cab` = 23 个文件、+14521/−442，全部落在 services/api/ 与 tests/integration/），证据 **55ea9e6**（HEAD，只新增 evidence/task-013-\*.{json,log} 四份、改 specs/tasks.json 的 TASK-013 为 in_progress、evidence/README.md 一段）。审查开始时主仓 HEAD=55ea9e6、工作区干净。
- 审查日期：2026-12-21（+08:00）。审查员：独立审查子代理（claude-sonnet-5-5），独立于实现代理（主代理）。
- 操作日志：evidence/slc007-implementation-review.log（全部命令与关键输出、退出码、变异补丁与红绿、清理证据）。
- 环境：Linux x86_64，1 CPU（全程串行）；Node v24.22.3（/opt/node-v24.22.3-linux-x64）；PostgreSQL 19.0（embedded-postgres 19.0.0-beta.20，仅测试）。三项摘要、门禁、构建、测试与全部变异在一次性克隆 /tmp/fh-review-t13 @ 55ea9e6 实算（tools/check_specs.py 取克隆自身），**克隆与两个临时 worktree 用后已删除**；主仓只做只读命令。

## 结论先行

**verdict: ready**，阻断项 **0**；非阻断发现 5 项（IR13I-01 medium、IR13I-02 low、IR13I-03 info、IR13I-04 info、IR13I-05 info），均不阻断 TASK-013 进入收口（收口时按第八节口径统一重取五个服务端任务的证据即可）。

verdict: ready
blocking: 0
findings: 7 组变异全部变红、三层证据独立复现一致；5 项非阻断发现，最大者为 addMember 200 上限判定的并发窗口（TOCTOU）与 evidence note 对「咨询锁」的不准确归因（IR13I-01，medium）。
rebind: TASK-001 rebind_ready；TASK-003 rebind_ready；TASK-004 rebind_ready；TASK-009 rebind_ready；TASK-010 rebind_ready

三项摘要（克隆实算，与 evidence/task-013-\*.json 及变更记录收口值逐字节一致）：

| 项 | 实算值 | 比对 |
| --- | --- | --- |
| SPEC `--digest` | `629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52` | = 两份证据 JSON 的 spec_digest ✔（4321cab 处同值，证据绑定在所审 HEAD 上依然有效） |
| TASKDEF `--task-digest` | `5052f5038eb6c49f26ac285115d320664971e3987a0db96b5100c50662009f44` | = 收口申报值 ✔ |
| CODE `--code-digest TASK-013` | `a45b52f2bbdc3da3e882322b53622aa9952d161b3b2c12ff255e2681be4dddfc` | = 两份证据 JSON 的 code_digest ✔ |

门禁（克隆实算 `python3 tools/check_specs.py`，exit=1）：**恰 88 条 FAIL = 58 条「证据规约快照过期」+ 30 条「缺当前代码证据」，无其他任何错误**。逐条归属：58 条 = 全部 12 个 done 任务的既有证据（绑旧 SPEC 650cdfa1…，CHG-011 规约批次使其过期，登记口径内）——TASK-001/003/004/009/010 各 6 条、TASK-002/005/006/007/008/011/012 各 4 条（每任务的条数 = 证据记录数 × 2：check_specs.py:419 与 :422 对 done 任务在「in_progress|done」与「done」两分支各调用一次 evidence()，即 IR10A-01 记录过、reviews/012 §1 同款说明的重复行翻倍）；30 条 = **恰** TASK-001/003/004/009/010 各 6 条——只有这五个任务的 allowed_paths（services/api/ + tests/integration/，与本任务完全相同）内的代码摘要由 1e105241… 变为 a45b52f2…；Android 七任务范围零改动，无此类行。预期内、无一条例外。

## 一、范围核对

- 4321cab 的 23 个文件全部在 TASK-013 allowed_paths（services/api/ 18 + tests/integration/ 5）内；contract.generated.json（+13285 行）为 `npm run gen:contract` 生成物，契约测试在干净克隆上重新生成并逐字节一致（我的克隆：构建后 `git status` 0 改动）。
- 55ea9e6 只新增四份证据文件 + evidence/README.md 一段 + specs/tasks.json 的 TASK-013 状态登记；`git diff 4321cab..55ea9e6 -- services/api tests/integration` **为空** → 证据运行对象与所审代码完全一致。
- 两份 evidence JSON：required 字段（id/layer/task/spec_digest/code_digest/cases/command/exit_code/output_path/timestamp/environment/note）齐全，exit_code=0，时间带 +08:00 时区；cases 恰 19 条（AC-701~713、AC-720~725）与 slc007-accounts 的 19 个测试逐条同名对应；日志 md5（97c22192…、885e6ba9…）实测一致；两份 .log 的通过数（5/5、88/88）与 note 申报一致；evidence/README.md 登记段与以上全部相符。

## 二、契约一致性（openapi.json 0.4.0、切片 007、DEC-029~038）

- **处理顺序**：app.ts `authenticate()`（onRequest）= 401 → 须改密 403 PASSWORD_CHANGE_REQUIRED；`onFrameworkError` 先走同一 authenticate 再归 400（畸形 URL 未认证仍 401）；members.ts 每个处理器 = 家庭资格 404 → 管理员 403 FORBIDDEN → 幂等键与字段 422 → 409；accounts.ts 匿名入口 = 422 → 429 → 401/403。契约侧「未声明 403 的已认证操作恰为 getCurrentAccount/changePassword/logout」由检查器规则 + contract.test.mjs 新增用例（`PASSWORD_CHANGE_ROUTES` 与契约逐项 deepEqual）双端钉住。
- **匿名入口与幂等豁免**：registerAccount/login 均 `security:[{}]` 且登记在 x-idempotency.exempt（login、registerAccount 两条，理由与切片一致）；gen-contract.mjs 对其余 security 形状直接生成失败（与检查器 SA-11 规则同源）；运行时 `ANONYMOUS_ROUTES` 由生成契约的 `anonymous` 标记驱动，不手工维护清单。
- **限流（DEC-034）**：login 每次 401、registerAccount 每次 403 各记一次（422 不计）；同一归一化手机号 10 分钟 5 次、同一来源 IP 10 分钟 30 次；窗口 = 首次失败 + 10 分钟（`remaining = list[0] + window − now`，过期项过滤即「之后清零」）；Retry-After = 距窗口结束秒数向上取整、至少 1（契约 RateLimited 头 minimum 1）；429 即使密码正确也不签发、不写入（AC-704 liveSessions 断言）；进程内计数、时钟可注入（`deps.now` 只注入 RateLimiter，别处不用）。手机号按归一化值计数（AC-704 用 `+86 138-0000-0001` 复验同计数）。FH_TRUST_PROXY=1 时 Fastify trustProxy 读 X-Forwarded-For 首项（与 DEC-034 一致；测试未行使该路径，见 IR13I-04）。
- **令牌与会话（DEC-034/INV-015/016）**：32 字节 randomBytes 的 base64url（43 字符）；库中只存 SHA-256 摘要（v6 对 token_digest 有 64 位十六进制 check 约束）；`bearerToken` 严格解析 Bearer（重复头/畸形 → 无凭证 → 401）；logout 只撤销当前会话（单条 UPDATE，按本请求令牌摘要）；changePassword 与 resetMemberPassword、reset-password.mjs 都在**同一事务**里写新哈希 + 撤销该账号全部会话；注册/登录/改密各签发一个新令牌且只在响应里出现一次（AC-703 断言响应文本中令牌恰出现一次）。
- **密码与手机号（DEC-034/035）**：scrypt N=16384/r=8/p=1/keylen 64、16 字节随机盐、格式 `scrypt$N$r$p$salt$hash`；哈希/校验**一律在事务之外**（register 先算哈希再开事务；changePassword 先算哈希；resetMemberPassword 两段事务之间算；脚本同；登录校验在无事务的池查询上）；密码 8~128 **码点**且不得全空白（Ajv minLength/maxLength/`\S`——本审查用 65/100 个 emoji 的直接探针证实运行时按码点而非 UTF-16 码元计数，与 DEC-035 字面一致）；手机号归一化（去空白/连字符、去 +86/86 前缀、`^1\d{10}$`，不匹配 422）；displayName 1~80 码点含非空白。
- **createFamily 单家庭前提**：事务级咨询锁 `LOCK_FAMILY` 下先查 `familyExists` 再查调用者有效资格，任一命中 409 STATE_CONFLICT（契约 409 引用 WriteConflict、x-invariants +INV-013）；与幂等重放检查同事务且在重放之后（重放语义不变，AC-006 保留）。
- **成员管理**：addMember 三种 409（已是有效成员 / 已在待注册名单 / 合计 ≥200，DEC-038）+ 已注册无资格账号直接恢复 member/active（joinedAt 重新计时）；insertInvite 有 (family_id, phone) where pending 部分唯一索引兜底并发同号；removeMember 先查待注册项再查成员（待注册项撤销 / 成员置 removed），唯一管理员（即自己）移除 409；resetMemberPassword 对自己 422 violations 指向 accountId、两段事务写前再确认资格；listMembers 无翻页参数、成员按 joinedAt 升序（同按 accountId）、待注册项按 createdAt 升序（同按 id）、不含已移除成员——与契约描述逐句一致。
- **迁移 v6**：只增不改——accounts 加 phone/display_name/password_hash 可空列 + 部分唯一索引，新表 sessions/member_invites + 部分唯一索引；例外是 must_change_password 为 **NOT NULL DEFAULT false**（与「可空列」措辞不符，语义等价，IR13I-03）。
- **运维脚本**：scripts/reset-password.mjs 只从 stdin 读一行新密码、校验 8~128 码点且非全空白、哈希在事务外、事务内写哈希 + 撤销全部会话 + 置须改密、成功只输出「已重置 <手机号>」、账号不存在 exit 2——与切片、AC-713、services/api/README.md 三处一致。

## 三、逐 AC 核对表（slc007-accounts.test.mjs 19 项，本审查独立复现 19/19）

| AC | 测试断言对条文的行使 | 可证伪 / 契约一致 |
| --- | --- | --- |
| AC-701 | 注册 201：令牌 43 字符 pattern、phone/displayName/mustChangePassword=false、membership=null、family=null、canCreateFamily=true；建家 201 currentMembership admin/active/accountId 同账号；getCurrentAccount 200 membership deepEqual、canCreateFamily 翻 false、无 sessionToken 键 | ✔ 每个子句各有断言；响应经 harness 契约校验器逐响应验证（SessionInfo/MemberList 等 schema + 必备头） |
| AC-702 | 三种被拒（首账号未建家时 B / 建家后 B / A 换密码再注册）同为 403 REGISTRATION_CLOSED；**三响应除 requestId 外 deepEqual**、键集 {code,message,requestId}、无 Idempotency-Replayed；authCounts 除 A 建家外不变（不建账号、不发令牌）；A 原密码仍登录 200 | ✔ 「不透露是哪一种」由逐字段相等直接行使 |
| AC-703 | accounts.password_hash 匹配 `scrypt$16384$8$1$…` 格式；sessions 恰 2 行、均 64 位十六进制且**恰为两枚令牌的 SHA-256**；accounts+sessions 全列 dump 不含密码与两枚令牌；登录响应中密码不出现、令牌恰出现一次、注册令牌不出现；**logSink（pino info 流收数组）断言：全部日志行含 `/accounts/login`（证明请求行确实被收集）且不含密码与两枚令牌** | ✔ logSink 覆盖本文件 before() 起的全部行（含请求行与错误行）；pino 默认序列化只有 method/url/id，无请求头与正文，实现与此一致（已核 app.ts 全部自定义日志语句只记 err+requestId） |
| AC-704 | 5×错误密码 401（无令牌、不回显、无 Retry-After）→ 第 6 次**正确密码** 429 RATE_LIMITED + Retry-After 整数 1..600；C 同 IP 照常 200；归一化写法 `+86 138-0000-0001` 仍 429（同计数）；liveSessions=3（被限流尝试不签发）；h.advance(10min+1) 后恢复 200；日志不含密码 | ✔ 窗口固定 10 分钟语义与实现一致；**IP 维度（30 次）未被任何用例行使** → IR13I-02 |
| AC-705 | T1 登出 200 {ok:true} → T1 401、**T2 仍 200**；当前密码错 422 violations=[{currentPassword,invalid}]、密码不变（旧密码可登录）、不回显；改密 200 新令牌 pattern、mustChangePassword=false；T2 401、T3 200；liveSessions=1、sessions 行数=4（撤销不删行）；旧密码 401、新密码 200 | ✔ 登出只撤销当前 vs 改密撤销全部的分界逐句行使 |
| AC-706 | addMember B/C 各 201 pending（`139 0000 0003` 归一化为 13900000003）；列表 admin+2 pending；B 注册 201 membership=该家庭 member/active、canCreateFamily=false、family 同家；**令牌直接可用**（列患者 200）；列表中 B 变成员、C 仍 pending；未添加的路人 403 | ✔ |
| AC-707 | 四个成员管理操作：成员 M 均 403 FORBIDDEN、夹具外人 X 均 404（**404 文本不含 familyId**）；无幂等键同样先 403/404（鉴权先于幂等键校验）；authCounts 与密码哈希快照不变 | ✔ 「没有任何变化」行使到位 |
| AC-708 | 移除 200 列表不含 M；M 旧令牌列患者 404、当前账号 membership/family=null、canCreateFamily=false；移除自己 409 STATE_CONFLICT 且列表不变；再添加同号 201 Member（accountId/member/active，**不需重新注册**）；撤销待注册项后该号注册 403 | ✔ INV-008 线性化与唯一管理员子句各有着落 |
| AC-709 | 重置 200 Member（无 passwordHash 键、不回显新密码）；M 旧令牌列患者 401、旧密码 401；新密码登录 200 **mustChangePassword=true**；列患者 403 PASSWORD_CHANGE_REQUIRED；**getCurrentAccount 200（放行）**；addMember（带须改密令牌）403（先于幂等键校验）；changePassword 200 mustChangePassword=false；新令牌列患者 200；管理员对自己重置 422 [{accountId,invalid}] | ✔ 放行的 positive 侧行使了 getCurrentAccount/changePassword；**logout 的放行无运行时用例**（清单由契约测试钉死，同一集合查找路径）→ IR13I-05 |
| AC-710 | 管理员 / 成员 M / 被移除的 R（另加无资格夹具）建家均 409 STATE_CONFLICT、无重放标记；families=1、memberships 计数与角色/状态快照不变 | ✔ 两种 409 分支都覆盖（有资格者走资格分支、被移除者走 familyExists 分支）；咨询锁下并发版由 AC-720 覆盖 |
| AC-711 | `+86 138-0000-0000` 注册 403 同 REGISTRATION_CLOSED（归一化后同一账号）；`12345`/`23800000000`/`abc` 各 422 violations 含 phone；密码 7 字符=out_of_range、129=too_long、全空格=invalid，均不回显；空白称呼 422；authCounts 不变 | ✔ 与 LoginCreate/RegisterCreate 的 minLength/maxLength/pattern 口径一致（密码留空=422 的 login 版在 AC-724） |
| AC-712 | 首次 201+令牌；第二次 403；**并发 3 次**均 403；registered=1、accounts=1；登录 200 且同一账号；**第 5 次失败仍 403、其后登录与注册都 429**；账号数恒为 1 | ✔ 限流次数核算（4<5）在测试注释中写明，与 DEC-034/SA-13 一致 |
| AC-713 | **spawnSync 真实进程**跑 scripts/reset-password.mjs（embedded PG 的 DATABASE_URL）；stdout 恰为「已重置 13800000001」、stderr 空、密码不在输出；两枚既有会话均 401；旧密码 401、新密码 200 且 mustChangePassword=true；不存在手机号非零退出且不输出密码 | ✔ |
| AC-720 | 两不同手机号并发注册恰一 201 一 403 REGISTRATION_CLOSED（胜者 canCreateFamily=true）；两夹具会话不同幂等键并发建家恰一 201 一 409 STATE_CONFLICT；库中 registered=1、accounts=3（1 注册+2 夹具）、families=1、activeMembers=1、active admin 恰 1 | ✔ 咨询锁 LOCK_REGISTER/LOCK_FAMILY 的并发判定由真实 Promise.all 并发行使 |
| AC-721 | X（不存在）/A（错密码）交替各 4 次：8×401、**除 requestId 外响应体逐字段 deepEqual**、均无令牌、不回显；**每次耗时 ≥10ms** 且 median(X) ≥ median(A)/2；liveSessions=1 | ✔ 等量 scrypt（DUMMY_HASH）由耗时断言证伪；m5 变异实证红在此处 |
| AC-722 | 再添加 B（成员）409、再添加 C（pending）409、不回显 phone、authCounts 不变；**197 次 addMember 逐个 201 补满** → 列表恰 200；再添加 D 409、列表仍 200；移除一个待注册项后添加 D 201（pending、无 accountId） | ✔ 三种 409 + 上限可达 + 恢复，全部行使；197 次的可达性核算与 reviews/016 一致 |
| AC-723 | 对自己重置 422 [{accountId,invalid}]、不回显；旧密码可登录、当前令牌可用、mustChangePassword=false、**密码哈希行逐字节不变**；liveSessions 只多 1（重登录）；`12345`/`abc`/41 字符手机号各 422 violations[0].field=phone、不产生待注册项 | ✔ |
| AC-724 | 6×422（两轮：手机号 12345/abc、密码留空）各带 violations、无令牌、不回显；**第 7 次错误密码 401 而非 429**（422 不计限流）；随后正确密码 200；liveSessions=2 | ✔ 「密码留空=422、7 字符=401」与 LoginCreate.minLength=1 逐字吻合（reviews/016 口径延续） |
| AC-725 | T1 登出 200 → 再登出 401 → T1 401、**T2 200**；liveSessions=1 | ✔ 重复登出不波及他会话，与 logout 契约描述逐句对应 |

汇总：19 条用例均从 `h.resetAll()` 全新服务器或既有夹具世界出发，期望来自 AC 文本而非实现；harness 对每个响应做契约校验（状态码须已声明、body schema、必备头、Cache-Control、requestId=X-Request-Id、Retry-After 语义）；未发现削弱期望或以模拟顶替真实之处。

## 四、代码质量与安全

- **SQL 全部参数化**（db/accounts.ts、members.ts、auth.ts、reset-password.mjs 逐条过目，无字符串拼接值）；部分唯一索引 + `on conflict do nothing/returning` 承接并发； advisory 锁用 `pg_advisory_xact_lock(hashtext())`。
- **错误不泄露**：503 统一无细节（内部 err 只进日志）；422 violations 只含字段路径（toViolations 映射，附加的 oneOf unknown-field 聚合不回显值）；403/429 体只有 code/message/requestId；AC-702/707/708/711/721/723/724 均有「不回显」断言。
- **会话撤销与密码写入同一事务**（changePassword、resetMemberPassword 第二段、reset-password.mjs）；RegistrationRejected 在事务内抛出 → 账号行与会话一并回滚（AC-712 账号数恒为 1 的实现基础）。
- **日志**：pino 默认请求行（method/url/id）+ 两处自定义语句只记 err/requestId；AC-703 的 logSink 断言实证密码/令牌不出现。
- **夹具**：`ok.<name>` 是真实 sessions 行（harness 直写 sha256 摘要，与服务端同一校验路径）；夹具账号无 phone/password_hash，`hasRegisteredAccount`/`getAccountByPhone` 均绕开 → 不能登录；`toAccount` 对无手机号账号显式抛错（不能冒充登录账号输出）。夹具令牌**不**匹配 TOKEN_PATTERN（43 字符 base64url）——这是正确状态：TOKEN_PATTERN 是服务端签发令牌的契约形状（AC-701/703/705 对签发令牌断言），夹具令牌只需满足 bearerToken 的 b64token 字符集。`resetWorld` 清表清单排除 accounts/sessions/schema_migrations（不误删）；`resetAll` 另清 accounts（cascade 连带 sessions）、忘记夹具名、清零限流。
- **注入时钟只影响限流器**（buildApp 仅把 deps.now 传给 RateLimiter；迁移、会话、业务时间戳全部走数据库 now()/Date 默认）。
- **services/api/README.md 与代码一致**：环境变量（DATABASE_URL/CURSOR_SECRET ≥32/STORAGE_ROOT/FH_TRUST_PROXY=1）、命令（build/migrate/start/test/reset-password 用法）、处理顺序句（401 → 须改密 403 → 400 → 404 → 403 → 422 → 409）、pino 不记头/正文的说法、scrypt 事务外与会话同事务撤销的描述，逐项核实相符。

## 五、变异验证（克隆内补丁 → 重建 → 只跑 slc007 → 还原核对干净）

| # | 变异内容（精确替换见留档 §5） | 结果 | 红在何处 |
| --- | --- | --- | --- |
| m1 | createFamily 删 `familyExists` 判定 | **红**（17/19） | AC-710（被移除者 R 的建家得 201 而非 409——有资格者仍被资格分支拦住）+ AC-720（并发建家 201+201） |
| m2 | 删 onRequest 须改密 403 守卫 | **红**（18/19） | AC-709（须改密令牌列患者得 200 而非 403 PASSWORD_CHANGE_REQUIRED） |
| m3 | login 401 不调 limiter.record | **红**（18/19） | AC-704（第 6 次正确密码得 200 而非 429） |
| m4 | logout 改 revokeAllSessions | **红**（17/19） | AC-705（T2 在 T1 登出后 401）+ AC-725 |
| m5 | 手机号不存在时跳过等量 scrypt（`: true`） | **红**（18/19） | AC-721（不存在侧耗时跌破 10ms、中位数比值断言失败） |
| m6 | sessions 存令牌明文（tokenDigest→恒等 + 删 v6 摘要 check） | **红**（15/19） | **AC-703 的 64 位十六进制正则断言失败**（库中 token_digest 为明文令牌；AC-707/710/720 同红是夹具会话按明文查不到的预期波及）。首次尝试因补丁把 SQL 注释写成 `//` 导致迁移失败、19 项全红——该次作废（非测试强度证据），改为 `--` 注释后重做得上述真实红点 |
| m7 | 删 200 上限判定 | **红**（18/19） | AC-722（合计 200 条时添加 D 得 201 而非 409） |

七组全部变红且红点即预言的验收断言（m6 首次的补丁错误已如实记录并重做）；每次变异后 `git checkout -- services/api/src` + 重建 + `git status` 0 改动；全部结束后 slc007 复跑 19/19（绿→红→绿闭环）。

## 六、证据日志核对（A 项）

- 契约证据：克隆重跑 `npm run test:contract` 5/5（含生成物新鲜度、须改密放行清单与契约一致、Ajv 全示例），与 task-013-contract.log 逐项相同。
- 集成证据：克隆重跑全量一次 88/88（exit=0，163615ms vs 登记日志 157477ms），slc001 15 + slc002 12 + slc002-review 16 + slc007-accounts 19 + slc006-* 8/6/6/4/2，与 task-013-integration.log 一致；slc007 单文件另跑两次（变异前后）均 19/19。
- 摘要在 4321cab 与 55ea9e6 两处逐字节相同（临时 worktree 实算）→ 证据虽在 4321cab 干净检出生成，绑定在所审 HEAD 上依然成立。
- 登记段（evidence/README.md）与 JSON 字段、日志、md5 互相一致；「同一次运行 88/88、构建后生成物逐字节未变」的申报与克隆实测行为相同。

## 七、发现清单

| ID | severity | blocking | status | file:line | 问题与证据 | 建议修法 |
| --- | --- | --- | --- | --- | --- | --- |
| IR13I-01 | medium | 否 | open | services/api/src/http/members.ts:84-85；evidence/task-013-integration.json（note） | addMember 的 200 上限判定是「先数再加」的两步，事务内**无咨询锁**：同一管理员并发提交两个不同手机号、计数恰在 199 时，两边都读到 199 并各自插入，合计可达 201，突破 DEC-038 上限并使 listMembers 违反 MemberList.items maxItems=200（上限是软破坏，移除成员后自愈）。另：integration 证据 note 把缓解写成「咨询锁经代码审读与规约比对」——addMember 处理器并没有咨询锁（LOCK_FAMILY/LOCK_REGISTER 只在 register/createFamily），该归因不成立 | addMember 事务内取 `LOCK_FAMILY`（与 createFamily 同锁即可串行化计数判定），或在插入后于同一事务复核计数；收口重绑时订正 note 措辞，或按 templates/change.md 给 DEC-038 补一句并发口径 |
| IR13I-02 | low | 否 | open | tests/integration/slc007-accounts.test.mjs（全局）；src/ratelimit.ts:20-25 | IP 维度限流（同一 IP 10 分钟 30 次）无用例行使：全部请求来自 127.0.0.1 且用例间失败数最高约 8，远低于 30；若 `limited()` 漏掉 ip 分支，现有 19 项不会变红（手机号分支已被 m3 类变异钉住；两分支代码对称，风险有限） | 补一条「同一 IP 30 次失败（跨手机号）→ 429、另一 IP 不受影响、窗口过后恢复」的用例，并把 IP 变异纳入下次强度验证 |
| IR13I-03 | info | 否 | open | services/api/src/db/migrations.ts:306 | v6 的 must_change_password 是 NOT NULL DEFAULT false，与 CHG-011 §6 / TASK-013 note「只增表与可空列」的字面不符；语义等价（PG 11+ 元数据级加列，既有行读为 false，「只增不改」意图未破坏），无行为差异 | 下次触碰规约时把措辞改为「只增列（含带默认值的非空列）」即可，代码不必改 |
| IR13I-04 | info | 否 | open | services/api/src/index.ts:15；tests/integration/harness.mjs:48 | FH_TRUST_PROXY / X-Forwarded-For 生产路径未被集成测试行使（无测试发送该头；harness 默认 trustProxy=true，仅在头存在时改变 req.ip）。代码走读与 DEC-034、README 一致，代理必须覆盖该头的告诫已写明 | 部署核对单覆盖该项；或后续补一条显式带 X-Forwarded-For 的限流归因用例 |
| IR13I-05 | info | 否 | open | tests/integration/slc007-accounts.test.mjs:595 | 两则细节：AC-724 同一断言 `!r.text.includes('mi-ma-0001')` 重复写两遍（外观冗余）；须改密期间 logout 的放行无运行时用例（放行清单由 contract.test 钉为恰三个入口，AC-709 已行使 getCurrentAccount/changePassword 的放行与两个业务操作的 403，logout 走同一 PASSWORD_CHANGE_ROUTES 集合查找，风险极低） | 下次触碰测试时顺手去重；如补 AC-709 变体可加一行「须改密令牌登出 200」 |

核对过、评估后不构成发现的点（留痕备查）：Ajv 长度校验按码点而非 UTF-16 码元计数（65/100 个 emoji 探针实证，与 DEC-035「码点」一致）；`must_change_password` 读侧 `=== true` 对 null 健壮；removeMember 对任意 admin 目标 409 在单家庭单管理员不变量下与切片「唯一的管理员不能移除自己」等价；register 与 addMember/removeMember 的跨事务竞态在部分唯一索引 + `where status='pending'` 更新 + RegistrationRejected 回滚下只落入切片允许的两种结局；夹具双资格账号（AC-005）只经 seedFamily 直写数据库，接口不可达；`getCurrentAccount` 对夹具账号会因 toAccount 抛错转 503——真实账号必有手机号，属夹具形态的显式拒绝而非缺陷。

## 八、波及与重绑（F 项）

1. **基线核实**：五个任务既有证据绑定 SPEC `650cdfa1…` / CODE `1e105241…`——在 d20a811 的临时 worktree 上用当时的 check_specs.py 实算复现（CODE ×2、SPEC 均一致）。`git log d20a811..HEAD -- services/api tests/integration` **恰一个提交 4321cab**，diffstat 与 51e9143..4321cab 完全一致 → 相对上次绑定以来这些路径内的全部变化就是本任务实现，无夹带。逐文件影响：auth.ts（夹具 AuthAdapter → 数据库会话存储，全部已认证操作的鉴权来源换轨而 401 语义不变）；contract.ts（anonymous 标记、allOperations、oneOf unknown-field 聚合——只影响校验消息）；errors.ts（Error.code 枚举 +4、forbidden/rateLimited 工厂——加性）；index.ts（AUTH_ADAPTER_MODULE 退役、FH_TRUST_PROXY 进场——CHG-011 §6 已申报）；app.ts（onRequest 须改密 403 门、rateLimiter 装饰、logSink logger 形状）；routes.ts（createFamily 增锁与两处 409——有意的行为变化，AC-001/005/013 已在 CHG-011 批次改写）；migrations.ts（v6 加性）；gen-contract.mjs（security 形状钉死 + anonymous）；package.json（test:integration 挂 slc007、reset-password 别名）；README（人读）；harness.mjs（fixtureAuth→真实会话行、resetWorld/resetAll/advance/resetRateLimit/authCounts/logSink）；slc001.test.mjs（AC-006/007/008/011/012 补 resetWorld 适配单家庭前提、AC-013 按改写条文改用 createPatient 行使——与新 AC-013 文本逐句一致）；slc002-review.test.mjs（buildApp 去掉 auth 参数）；contract.test.mjs（放行清单钉子 + oneOf deref）；slc007-accounts.test.mjs（新增 615 行）。
2. **回归用例**：五个任务的回归（slc001 15、slc002 12、slc002-review 16、slc006-* 8/6/6/4/2）在我克隆的同一次全量运行里全部通过（88/88、exit=0），与登记日志一致——重取时按原口径直接换绑即可，无期望需要调整。createFamily 的有意行为变化已被 slc001 的适配（resetWorld + AC-013 改写）与 AC 条文改写互相咬合，属「规约先行改写、测试按新条文行使」，不是期望减弱。
3. **结论行**：rebind: TASK-001 rebind_ready；TASK-003 rebind_ready；TASK-004 rebind_ready；TASK-009 rebind_ready；TASK-010 rebind_ready——证据过期纯因本任务实现提交，收口时在干净检出统一重取 contract/integration 并换绑审查记录即可（当前门禁 88 条与登记预期恰合）。

## 九、局限（未做的事）

- 未测多实例部署下的限流（DEC-034 明示单实例内存计数，进程重启清零）；未在真实反向代理后测 X-Forwarded-For（IR13I-04）。
- 未做 addMember 200 上限的并发压测（IR13I-01 的竞态是代码走读结论，未复现出越界实例）；AC-720 的并发行使真实但规模小（2 并发）。
- 未测 Android 客户端（TASK-014/015 范围）；AC-701~725 保持 specified，本审查只证明服务端集成层。
- 未验证识别/存储端口的真实质量（DEC-012/013 既定边界）；未重跑检查器自测全量（门禁与本任务变异已覆盖本批规则路径，与既往各轮口径一致）。
- 用户原话仅与 DEC-029~033 文本互证（015/016 延续口径）；未读会话线程。
- 全量集成只跑了一次（任务口径上限）；变异只做了指定的 7 组，未扩展成全量变异矩阵。

## 十、结论

TASK-013 的实现（4321cab）经独立复算与变异验证**成立**：三项摘要与两份证据逐字节一致；门禁恰 88 条已知项（58+30，逐条归属清楚、全部预期内）；契约 5/5、slc007 19/19、全量 88/88 独立复现；七组变异全部在预言的验收断言上变红（m6 首次补丁错误已作废重做并如实留档）；处理顺序、限流口径、令牌/摘要、scrypt 事务外、密码与手机号规则、单家庭前提、成员管理失败语义、迁移加性、运维脚本、日志卫生、夹具形态与 README 逐项与规约相符。**用户升级判断（AGENTS.md 第 2 条）：无需**——五项发现均为可逆工程选择或测试强度补充，不涉及共同可见范围、删除语义、外部费用或首版范围。阻断 0，verdict: **ready**——TASK-013 可进入收口：按第八节统一重取五个服务端任务证据、处理 IR13I-01 的 note 订正（建议随收口提交一并补 addMember 锁或规约澄清）。
