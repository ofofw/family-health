# CHG 011 账号登录与直接进入（SLC-007）

- 日期：2026-12-21（用户决定的原话与时间戳见第 2 节）
- 触发：用户（App 直接进入、服务地址写死、手机号 + 密码注册登录、一个手机号属于一个家庭；对三项产品选择回复「按建议」）；工程（把已确认的提案落为规约）
- 性质：DEC-005 由 DEC-029 取代；新增 DEC-028~037（用户 6 条、工程 4 条）、RQ-017、INV-013~016；契约 0.3.0 → 0.4.0（9 个新操作，createFamily 增加单家庭前提）；新增 AC-701~721 与 AC-406，改写 AC-001/005/013 的给定；新增 SLC-007 与 TASK-013~015；检查器增加「幂等豁免」规则。不扩大首版范围：登录是首版 App 进入家庭的必经入口，仍无短信、无离线
- 状态：规约批次已落（SLC-007 为 specified）；第一轮独立审查中断后做了自审修订；就绪审查、证据重绑与独立审查见第 7、8 节

## 1. 变更ID与原因

CHG-011。App 此前第一屏是「连接家庭病历服务」（填服务地址与访问凭证），家庭页要手填家庭 ID。它们存在只因 DEC-005（登录方式未决）没有结论。用户 2026-12-19 与 2026-12-21 给出明确指令：不要环境选择、地址写死在安装包里、首次使用以账号密码注册登录、不需要邀请码、一个手机号属于一个家庭。讨论稿（changes/proposals/011-account-login-and-direct-entry.md，提交 a0d3aa4）就剩三个产品选择，用户回复「按建议」。据此把登录、成员管理与直接进入写成规约，供 TASK-013~015 实现。

## 2. 用户指令或工程依据

原话（逐字，取自会话记录；时间戳未留存的如实注明）：

- 用户，2026-12-19（时刻未留存）：「APP不要选择环境连接，直接进入APP」
- 用户，2026-12-19（时刻未留存，回答「地址写在哪里」的第 1 项）：「1、写死在安装包里」
- 用户，2026-12-21 12:14:22（UTC+8）：「测试包也是指向这台服务器，我本机没有测试环境，不需要家庭邀请码，流程要尽量简化，首次使用，使用账号密码注册登录。一个手机号属于一个家庭，跟手机设备没关系」
- 用户，2026-12-21（提案 a0d3aa4 出示之后，时刻未留存）：「按建议」——即提案第 2 节的三个选择：(1) 管理员添加家人手机号，家人用该手机号注册后直接进入；(2) 服务器只给一个家庭用，第一个注册的账号建家成为管理员，此后只有管理员添加过的手机号能注册；(3) 忘记密码由管理员重置，成员登录后先改密码。

含义：DEC-028（服务地址写死、直接进入）、DEC-029（手机号 + 密码，取代 DEC-005）、DEC-030（一个手机号一个家庭）、DEC-031/032/033（三项产品选择）。其余是工程选择：DEC-034（密码与会话保存、限流阈值）、DEC-035（手机号与输入规则）、DEC-036（FH_BASE_URL 构建参数）、DEC-037（客户端会话保存与启动核实），均在用户决定之内，可逆。

## 3. 原行为与新行为

原：App 第一屏收集服务地址与访问凭证（夹具令牌 `ok.<name>`），家庭页手填家庭 ID 或创建家庭；服务端只有 `AuthAdapter` 边界，没有 `AUTH_ADAPTER_MODULE` 就拒绝启动；一个账号可有多份家庭资格；成员管理没有接口。

新：

1. App 没有环境选择、服务地址输入与家庭 ID 输入。服务地址是构建参数 `FH_BASE_URL`，未提供或非回环却非 https 时构建失败（DEC-036）；测试包与正式包指向同一台服务器（DEC-028）。
2. 账号以归一化手机号唯一标识，密码以 scrypt 哈希保存；注册、登录、修改密码各签发一个会话令牌，数据库只存其 SHA-256 摘要；登出撤销当前会话，修改或重置密码撤销该账号全部旧会话（DEC-034，INV-015/016）。
3. 注册只对两种情况开放：这个账号是服务器上的首个账号；手机号在管理员的待注册名单里（INV-014、DEC-032）。其余一律 403 REGISTRATION_CLOSED——手机号已经注册也是同一个响应，不透露是哪一种，也不透露原密码是否正确。`canCreateFamily` 当且仅当服务器还没有家庭，这只发生在首个账号建成家庭之前。注册不要求 Idempotency-Key：手机号是天然唯一键，重复提交得到 403，客户端改用同一手机号与密码登录来恢复丢失的响应。
4. createFamily 增加前提：服务器已有家庭或调用账号已有有效资格时 409 STATE_CONFLICT（INV-013）。
5. 管理员可列出成员、添加手机号（未注册得到待注册项；已注册则直接恢复资格）、移除成员或待注册项（唯一管理员不能移除自己）、为成员重置密码。普通成员 403，非成员 404。
6. 被重置过密码的账号登录后必须先改密码：除 getCurrentAccount、changePassword、logout 外一律 403 PASSWORD_CHANGE_REQUIRED。
7. 登录与注册失败限流：同一手机号 10 分钟 5 次、同一来源 IP 10 分钟 30 次失败后 429，即使密码正确（DEC-034）。判定顺序 login 为 422 → 429 → 401，registerAccount 为 422 → 429 → 403。login 对「手机号不存在」与「密码错误」在响应体与耗时上都不可区分（手机号不存在时也做一次等量的 scrypt 计算）。
8. Android：本地会话用 Keystore 密钥加密保存；启动先调用 getCurrentAccount，有有效资格就直接进家庭档案页，不闪登录页；除登录、注册以外的任一 401 清除会话回登录页并提示「登录已失效，请重新登录」；注册被拒时先用刚填的手机号与密码登录一次再提示；强制改密页没有跳过入口（DEC-037）。
9. 新增 AC-701~721（服务端 15 条、Android 6 条）与 AC-406（模拟器验收）；登记 TASK-013（服务端）、TASK-014（Android）、TASK-015（模拟器验收）。AC-001/005/013 的给定按新前提改写，期望不变弱：AC-005 的「同时属于 A/B」账号改为只能由数据库夹具写入；AC-013 改用 createPatient 行使（createFamily 今后每个账号只能成功一次）。
10. 检查器：`security: [{}]` 的显式匿名入口只能是 POST，且必须登记在 `x-idempotency.exempt`（写明理由）；豁免的操作不要求幂等键与 409，但必须声明 422、429、503 与 401/403 之一；未登记的匿名 POST 仍按普通 POST 检查。「重复提交不产生第二个资源靠天然唯一键」由就绪审查核对，检查器不声称验证。
11. 契约细则：addMember 的 201 是 Member 或 MemberInvite 二选一（oneOf）；成员与待注册项合计上限 200，超出时 409 STATE_CONFLICT；列表排序（成员按 joinedAt、待注册项按 createdAt）与 joinedAt 的含义（当前这段资格的开始时间）写明。

## 4. 影响的RQ、INV、SLC、operationId、AC、TASK

- RQ：新增 017（用户原话，user_confirmed）；002 在 SLC-007 的成员管理用例里行使。
- INV：新增 013（单家庭归属）、014（注册与成员管理受控）、015（凭证不外泄）、016（会话可撤销）；SLC-007 另行使 001、008。
- SLC：新增 SLC-007（specified，待就绪审查）；SLC-001 的 createFamily 细化（范围文字、AC-001/005/013）；SLC-005 增加 AC-406。
- operationId：新增 registerAccount、login、logout、getCurrentAccount、changePassword、listMembers、addMember、removeMember、resetMemberPassword；createFamily 的 409 由仅幂等冲突扩为含 STATE_CONFLICT；`Error.code` 枚举增加 FORBIDDEN、REGISTRATION_CLOSED、PASSWORD_CHANGE_REQUIRED、RATE_LIMITED；`Unauthenticated`、`bearerAuth` 的描述改写。其余 25 个操作的结构不变。
- AC：新增 AC-701~725、AC-406；改写 AC-001、AC-005、AC-013。
- TASK：新增 TASK-013、014、015（planned）。

## 5. 是否改变共享/删除/费用/首版范围及已有授权依据

- 共享语义：INV-001（家庭隔离）与 INV-008（资格实时校验）不变；成员管理是新的仅管理员操作，普通成员 403、非成员 404，不新增跨家庭通道。手机号对管理员完整显示（辨认成员所需），对普通成员不显示（listMembers 仅管理员）。
- 删除语义：无。移除成员只把资格置为 removed，账号、患者、资料与个人关注项都保留；与回收站 30 天规则（DEC-017）无关。
- 费用：无。scrypt、随机数、摘要都是本地计算，不调用任何外部服务；凭 AGENTS.md 第 8 条，仓库与安装包里没有任何外部服务凭证。
- 首版范围：不扩大。登录是进入家庭的必经入口，RQ-017 由用户原话确认；仍无短信验证码、无离线病历、无家庭切换。
- 已有授权依据：用户 2026-12-19、2026-12-21 原话与「按建议」。设备口径沿用 DEC-011/022/023/024/025：AC-406 是模拟器用例，由用户触发，测试侧只报告不提交；AC-401 仍是真机门槛。

## 6. 数据迁移、兼容、异步任务与回退影响

- 迁移只增不改：`accounts` 增加列（手机号、称呼、密码哈希可空；须改密标记非空、默认 false——IR13I-03 订正措辞；手机号上建部分唯一索引），新表 `sessions`、`member_invites`。既有行都是测试夹具账号，没有手机号和密码，不能登录，其会话继续由夹具直接写数据库。
- 契约兼容：除 createFamily 多一种 409 原因外全是新增；`Error.code` 枚举只增。客户端对未知 code 应按 message 兜底。
- 运行环境：`AUTH_ADAPTER_MODULE` 退役，服务端不再因缺少它而拒绝启动；新增可选的 `FH_TRUST_PROXY=1`。运维重置密码脚本随 TASK-013 交付，读取服务器本地的数据库连接（不进仓库、不进日志）。
- 客户端：调试包的 `DEFAULT_BASE_URL` 退役，改为必填的 `FH_BASE_URL`；`tests/android/run-integration.mjs` 与 `run-device.mjs` 显式传入回环地址。旧安装包靠手填夹具令牌，新服务端没有这些会话，所以服务端升级后旧安装包必须一起更换（尚未对外发布，无在用用户）。
- 异步任务：无新增。
- 回退：规约层面可整体回退本变更提交；实现层面新旧表并存，回退服务端时新表闲置即可。

## 7. 需要重验或失效的证据

规约摘要随本批变化，以下证据在登记时即过期（检查器逐条列出「证据规约快照过期」）；实现 TASK-013/014 后各任务范围内的代码摘要也会变化。按原口径重取，不降低任何既有用例的期望。

| 任务 | 范围 | 本批使其过期的原因 | 实现后还要重取的原因 |
| --- | --- | --- | --- |
| TASK-001、003、004、009、010 | services/api、tests/integration | 规约摘要 | 新路由、内置账号适配器、迁移、harness 改为真实注册登录；契约测试随 0.4.0 重建 |
| TASK-002、005、006、011 | apps/android、tests/android | 规约摘要 | 登录页取代连接页、Keystore 会话、FH_BASE_URL、401 统一处理 |
| TASK-007、008、012 | apps/android、tests/android | 规约摘要 | 同上；设备用例改经登录页进入，需用户在 VPS 模拟器上重跑（DEC-025） |

SLC-001/002/006 的就绪记录同时过期，重绑方式见第 8 节。检查器自测的基线用例（`test_baseline` 要求全绿）在证据重取完成前会失败，届时重跑；本批只跑了与检查器规则改动相关的用例（第 9 节）。台账里随下次触碰一并处理的遗留项不变：apps/android 的 IR12D-01、IR11C-01/02、IR6T-01、IR2-19/20，services/api 的 IR11A-06。

## 8. 独立审查结论、遗留问题

第一轮独立审查（委派 claude-sonnet-5-5，2026-12-21 14:29–14:43 CST，隔离方式 shared）：审查方读完检查器测试、规约差异与决策之后，因 API 五小时用量上限中断（限额 17:15:56 重置）。没有产出报告，也就没有结论。中断前的推理记录里已经指出一处阻断级矛盾：INV-016 与 DEC-034 第 (3) 条把登出也写成「撤销该账号全部会话」，与切片、契约（logout：其他设备的会话不受影响）和 AC-705（登出后 T2 仍可用）矛盾。主代理逐处核实属实，已把 INV-016 与 DEC-034(3) 改成「登出只撤销当前会话」。

这不算通过审查。修订后的状态仍须完整走一轮就绪审查（SLC-007 就绪 + SLC-001 增量 + SLC-002/006 重绑复核），结论待补在下面。

自审修订（中断之后，主代理在 9d4fbfc 之上自查，与上面的修正同一提交）：

| 编号 | 发现 | 处理 |
| --- | --- | --- |
| SA-01 | INV-016、DEC-034(3)：登出被写成撤销全部会话（即中断前审查方指出的那一处） | 改为登出只撤销当前会话 |
| SA-02 | registerAccount 的幂等设计（`x-idempotency.anonymousCreate`：同键同载荷重放换发新令牌）让持有旧请求（键 + 旧密码）的人在密码被本人修改或被管理员重置之后仍能换发有效令牌，绕过 INV-016 与登录限流 | 取消幂等键：手机号是天然唯一键，重复提交 403，客户端转登录；`Idempotency-Replayed` 头与 registerAccount 的 409 一并删除，检查器规则随之调整 |
| SA-03 | 注册资格三种写法不一致：切片与 domain.md 写「服务器还没有家庭的引导期」，INV-014、DEC-032 与契约写「首个账号」 | 统一为首个账号；首个账号没建家时别的手机号同样不能注册，消除「引导期被抢注却没有资格」的账号状态 |
| SA-04 | registerAccount 用 409 表示手机号已注册、403 表示未被添加，等于一个「某手机号是否已注册」的查询口，与 login 的不区分口径不一致 | 两者同为 403 REGISTRATION_CLOSED；AC-702、AC-711、AC-712 按此改写（AC-712 由「注册重试幂等」改为「注册重试不产生第二个账号」，kind 由 positive 改为 boundary，期望不降） |
| SA-05 | login 没写判定顺序，也没要求耗时不可区分；限流没写 422 是否计数、手机号归一化后是否共用计数 | 切片与契约写明：422 → 429 → 401 / 403，422 不计数，按归一化手机号计数 |
| SA-06 | 没有用例覆盖并发（首个账号、单家庭）与登录不泄露账号是否存在 | 新增 AC-720、AC-721，归 TASK-013 |
| SA-07 | 契约描述与结构不一致：schema 写「称呼可在注册后修改」（非目标里明确不做）；currentPassword 写「错误时 401」（契约与切片是 422）；addMember 的 201 用一个字段拼凑的 MemberOrInvite；canCreateFamily 的说明没指向首个账号 | 逐项改正；addMember 201 改 oneOf 并删除 MemberOrInvite |
| SA-08 | 检查器允许未登记的匿名 POST 只要声明 403/409/422/429/503 就通过，豁免规则还要求「不返回 201」，与注册是创建入口矛盾 | 匿名 POST 必须登记豁免；豁免项改为须声明 422/429/503 与 401/403 之一 |
| SA-09 | Android 一节「任一请求 401」会把 login 自身的 401 当成会话失效；注册被拒后的恢复路径没写 | 改为「除登录、注册以外的任一请求 401」；注册被拒时先登录一次再提示 |
| SA-10 | 成员列表没有上限、排序与 joinedAt 的含义；首个账号之前服务对任何人都开放注册这一部署前提没写 | 上限 200（超出 409）、排序与 joinedAt 含义写入契约；部署前提写入切片 |

遗留问题：无新增。第 7 节列出的台账遗留项不变。

第二轮独立审查（委派 claude-sonnet-5-5，2026-12-21 17:16–17:37 CST）：审查方在 /tmp 副本上做完了检查器匿名/豁免规则的变异试验、翻 ready 干跑与预告摘要复核、契约示例的 ajv 全量校验，随后在写报告之前再次因 API 五小时用量上限中断（限额 20:40:58 重置）。没有产出报告，不构成结论。

中断前的推理记录里有一处可复现的绕过，先于下一轮审查修掉（主代理自查，仍须由下一轮独立审查验证）：

| 编号 | 发现 | 处理 |
| --- | --- | --- |
| SA-11 | 检查器只用 `security == [{}]` 识别匿名入口，其余形状一律按「已认证」放行：`security: [{bearerAuth}, {}]`（OR 写法，语义上等于匿名）或 `[]`（继承全局声明）的匿名 POST 带上幂等键就能逃过「匿名入口必须登记幂等豁免」，而服务端只把恰为 `[{}]` 的入口当匿名，登记与运行时判定脱节 | 检查器改为 security 只接受两种形状：恰为全局认证要求，或恰为 `[{}]`；其余一律报错。自测新增 test_security_shape_is_pinned（OR 写法、空数组、重复项，对已登记与未登记的操作各试一遍） |
| SA-12 | 服务端沙箱集成测试（TASK-013 草稿，尚未入库）暴露契约缺口：须改密账号的会话除 getCurrentAccount、changePassword、logout 外，调用任何已认证操作都会被 403 PASSWORD_CHANGE_REQUIRED 拦下（切片「失败语义与授权顺序」），但契约只给 4 个成员管理操作声明了 403，listPatients、createFamily 等 26 个操作返回的是契约外状态码；检查器的必要响应清单也不含 403 | openapi.json 给这 26 个已认证操作补上 403（引用同一个 Forbidden 响应，描述已含 PASSWORD_CHANGE_REQUIRED）；放行的三个入口与匿名入口不要求 403。检查器加入放行清单并要求其余已认证操作声明 403，清单引用不存在的操作报错。自测新增 test_authenticated_operations_declare_forbidden。切片文档在授权顺序后写明这条契约约定 |
| SA-13 | AC-712 没写并发提交的次数：注册被拒与登录失败共用同一手机号的限流计数（DEC-034），若并发提交 4 次以上，这个手机号的失败数达到阈值，AC 期望的「随后登录 200」就不成立——用例与限流规则之间留了一个依赖次数的空档 | when 写明并发提交三次（连同前一次累计 4 次被拒，低于阈值），登录 200 的期望不再依赖未写明的次数；沙箱集成测试按此编写，并另行断言第 5 次被拒仍是 403、之后登录与注册 429（提交 87e6863） |

第三轮独立审查（委派 claude-sonnet-5-5，2026-12-21 20:42–21:00 CST，隔离方式 shared，报告 reviews/015-slc007-readiness.md，命令记录 evidence/slc-readiness-review-chg011.log）：verdict ready，阻断 0；SLC-001/002/006 rebind_ready。审查方在 HEAD 8dafa26 上按 SA-01~13 逐项对照文件与命令，在 /tmp 副本上复做了变异试验 (a)~(e)（含「删除 listPatients 的 403 → 缺必要响应」）与翻 ready 干跑（复现预告值 a5efbb19…、门禁 65 条），用 ajv 8 全量校验 154 个契约示例 0 失败，并逐用例核算了 SA-13 的限流次数（报告第十二节）。审查方声明：第 2 节的用户原话只与决策文本互证、未读会话线程；TASK-013 的沙箱实现不在仓库内、不在本轮范围（报告第十三节）。

发现 7 项，均非阻断（1 中、3 低、3 信息）。按 SLC-006 的先例，先修订、再对修订量做一轮增量复审，复审 ready 后才翻 ready：

| 编号 | 审查发现 | 处理 |
| --- | --- | --- |
| RR-01 | IR7R-01：MemberList 的 schema 级示例把同一账号（爸爸）写成 admin 与 member 两条有效成员，违反 INV-013 | 第一条改为管理员妈妈（accountId 78c4b180…、13800000000、joinedAt 04:00:00Z），与 listMembers 操作级示例一致 |
| RR-02 | IR7R-02：README 状态句仍写「DEC-005（登录方式）…仍 open」 | 改为 DEC-005 已由 DEC-029 取代、DEC-007 仍 open；README 是人读文件，不进规约摘要 |
| RR-03 | IR7R-03：成员与待注册项合计上限 200 只在切片与契约里出现，未按 DEC-026/027 的先例登记决策 | 新增 DEC-038（工程、adopted：合计不超过 200、超出 409 STATE_CONFLICT、listMembers 不翻页）；切片与契约描述引用 DEC-038；TASK-013 的 blocking_decisions 加入 DEC-038 |
| RR-04 | IR7R-04：addMember 的三种 409、resetMemberPassword 对自己的 422、login/addMember 的字段 422、logout 重复登出 401 都是有定义无用例的失败语义 | 新增 AC-722（三种 409，移除一项后恢复可添加）、AC-723（对自己重置 422 且一切不变；无效手机号 422 不产生待注册项）、AC-724（login 字段 422 不回显密码、不计入限流）、AC-725（重复登出 401，另一台设备的会话不受影响），归 SLC-007 与 TASK-013。AC-724 按契约写「密码留空」：LoginCreate 只要求非空，7 个字符的密码是 401 而不是 422 |
| RR-05 | IR7R-05：检查器 sample() 遇 oneOf 既不选分支也不报错，oneOf 下的示例实际未被校验 | sample() 对 oneOf 逐分支校验，至少一个分支完整通过才算通过，全部失败时合并成一条错误；自测新增 test_oneof_example_must_match_one_branch |
| RR-06 | IR7R-06：Member 与 MemberInvite 的 oneOf 没有 discriminator | addMember 201 与 MemberList.items 的 oneOf 用 description 写明以 accountId 有无（及 status）区分，客户端不依赖分支顺序 |
| RR-07 | IR7R-07：会话数没有上限（信息） | 首版不处理，记入就绪记录的 findings（status open）：一家人规模与单实例口径下可接受；如需收紧属可逆工程选择，届时改 DEC-034 与契约并重新取证 |

第四轮增量复审（委派 claude-sonnet-5-5，2026-12-21 21:29–21:41 CST，隔离方式 shared，报告 reviews/016-slc007-readiness-delta.md，命令记录 evidence/slc-readiness-review-chg011-delta.log，所审 HEAD 1f4f170）：verdict ready，阻断 0，无新发现；SLC-001/002/006 rebind_ready 延续。审查方只审第三轮之后的修订量（8dafa26..1f4f170，10 个文件 +173/−14）：RR-01~06 逐项以当前文本与命令输出核对全部成立；AC-722~725 逐条核实可证伪、与契约一致（「密码留空=422、7 字符=401」与 LoginCreate.minLength=1 逐字吻合；200 上限经 197 次 addMember 可达；AC-724 的 6×422 计 0 次 + 1×401 低于阈值）、恰由 TASK-013 承接；DEC-038 五键齐全、与 maxItems=200/409/无分页一致、按 DEC-027 先例核对无漏引；检查器 oneOf 改动经代码走读与三项变异核实（两处应报错各恰一条、恢复后与真实仓库门禁逐行 diff 为空），`-k oneof_example` 自测通过；实测复现摘要 d30fa24f…、任务定义摘要 5052f503…、门禁恰 64 条，翻 ready 干跑复现预告值 629fbf17… 与 65 条，模拟登记后回到 64 条（实证 open 非阻断发现可通过检查器）。8dafa26↔1f4f170 逐键比较：三切片 26 个操作、55 条用例、3 条切片条目 deep-equal。升级判断：无需——DEC-038 是可逆工程选择，AC-724 是契约既有口径，RR-07 留 open 是可逆的暂缓处理，均不触发 AGENTS.md 第 2 条。

收口（2026-12-21，基于 b3c4e12）：按两轮 ready 结论翻 SLC-007 为 ready（slices.json 的 status 与 review 指针、切片文件第 3 行状态句），登记 reviews/007-slice-readiness.json（第三、四轮审查条目 + 翻 ready 后绑定；findings 携带 IR7R-01~07：六项 resolved，IR7R-07 会话数无上限 open 非阻断，首版不处理），三份就绪记录（SLC-001/002/006）换绑到翻 ready 后的摘要并追加审查员 rebind_ready 条目与主代理登记条目，登记说明见 reviews/017-rebind-chg011.md（含 2d2f4b9 ↔ 1f4f170 的机械逐键核对：既有 26 个操作中 25 个只多一个 403 声明、只有 createFamily 另有三处已过审的变化；既有需求与不变量、TASK-001~012 定义、SLC-002/006 的用例零变化）。

TASK-013 实现独立审查（委派 claude-sonnet-5-5，2026-12-21 22:52–23:13 CST，隔离方式 shared，报告 reviews/018-slc007-implementation.md，命令记录 evidence/slc007-implementation-review.log，所审代码 4321cab / 证据 55ea9e6）：verdict ready，阻断 0；非阻断 5 项（IR13I-01 medium、IR13I-02 low、IR13I-03/04/05 info）；TASK-001/003/004/009/010 rebind_ready。审查方在一次性克隆独立复现三项摘要、门禁 88 条（58 过期 + 30 缺当前代码证据）、契约 5/5、slc007 19/19、全量 88/88，7 组变异全部红在预言的验收断言上。按 SLC-006 的先例，先修订、再对修订量做一轮增量复审：

| 编号 | 审查发现 | 处理 |
| --- | --- | --- |
| IR13I-01 | addMember 的合计上限 200 是「先数再加」且事务内无咨询锁：计数恰 199 时两笔并发都能插入，突破 DEC-038（软破坏，移除后自愈）；integration 证据 note 把缓解归给并不存在的咨询锁 | 9e336f1：addMember 事务内、幂等声明之后取 LOCK_FAMILY（与 createFamily 同锁，每事务至多一把咨询锁、无死锁链）；修订前实测合计 198 时三笔并发 5/5 次三个 201，加锁后 [201,201,409]；AC-722 增并发添加断言；note 随重写订正 |
| IR13I-02 | IP 维度限流（同一 IP 10 分钟 30 次）无用例行使 | AC-704 增 IP 维度断言：6 个手机号 × 5 次 = 30 次失败（X-Forwarded-For 203.0.113.7）后，零失败的手机号同 IP 也 429 + Retry-After；换 IP 401；窗口过后恢复；liveSessions 不变。变异去掉 IP 分支红在第 31 次 401≠429 |
| IR13I-03 | v6 的 must_change_password 是 NOT NULL DEFAULT false，与「只增表与可空列」字面不符（info，无行为差异） | migrations.ts 注释、本记录 §6、TASK-013 note 订正为「只增列（含带默认值的非空列）」；specs/slices/007 任务清单行的一句有意留待下次触碰 specs/ 的批次订正——改它即换规约摘要、牵动四份就绪记录与两份证据换绑，info 级收益不抵代价（登记口径见 reviews/019 第七节） |
| IR13I-04 | FH_TRUST_PROXY / X-Forwarded-For 链路未被集成测试行使 | AC-704 显式带 X-Forwarded-For 断言归因（trustProxy → req.ip 取首项经 fastify/proxy-addr/forwarded 源码走读证实）；真实反向代理之后的链路留部署核对单 |
| IR13I-05 | AC-724 重复断言；须改密期间 logout 的放行无运行时用例 | AC-724 去重；AC-709 增须改密期间 logout 放行断言（200 → 同令牌 401，须改密标记不清）。变异删放行红在登出 403 |

第二轮增量复审（委派 claude-sonnet-5-5，2026-12-21 23:34–23:53 CST，隔离方式 shared，报告 reviews/019-slc007-implementation-2.md，命令记录 evidence/slc007-implementation-review-2.log，所审修订 9e336f1 / 证据 fcd33ee）：verdict ready，阻断 0；IR13I-01/02/04/05 fixed、IR13I-03 open（收窄为规约侧一句）；新发现 1 项 info（IR13J-01：claimIdempotency 的 `set local lock_timeout='3s'` 是事务级设置，溢出到 createFamily/addMember 的咨询锁等待，病态争用下 55P03 → 503 而非 409/429，registerAccount 的锁等待则无此上限；单家庭规模不可达，createFamily 同款为既有形态，留待下次触碰并发/健壮性时统一）；TASK-001/003/004/009/010 rebind_ready。审查方独立复现三组变异（删锁 3/3 红在 [201,201,201]≠[201,201,409]、删 IP 分支红在第 31 次 401≠429、删 logout 放行红在登出 403），还原后 19/19 绿；逐次核算 AC-704 的计数无串扰；三项摘要与门禁逐字节一致；用户升级判断：无需。

TASK-013 收口（2026-12-21，两轮 ready 后翻 done、五任务重绑）：登记 evidence/task-013-review.json（第一轮留档，代码摘要 a45b52f2… 已过期，不进证据列表）与 task-013-review-2.json（EV-TASK-013-REVIEW-2，verdict ready；findings：IR13J-01 open(info)、IR13I-01/02/04/05 fixed、IR13I-03 open(info)）；TASK-001/003/004/009/010 的 contract/integration 记录换绑到 TASK-013 修订后的干净检出运行（同一次运行、日志逐字节同 task-013-*.log），新增重绑审查记录 task-001-review-15 / task-003-review-8 / task-004-review-7 / task-009-review-3 / task-010-review-3（rebind_ready，台账原样沿袭；IR13J-01 的 createFamily 侧在 TASK-001 记录里交叉引用）；tasks.json 的 TASK-013 → done。遗留：IR13I-03（规约侧一句，随下次触碰 specs/ 订正）、IR13J-01（随下次触碰并发/健壮性统一），以及既有台账 IR7R-07、IR12D-01、IR11C-01/02、IR6T-01、IR2-19/20、IR11A-06 与五个服务端任务记录里沿袭的 open 项。

## 9. 当前文件快照及执行证据

规约批次（2026-12-21，基于 a0d3aa4，提交 9d4fbfc）：

- 文件：specs/decisions.json（DEC-005 → superseded；新增 DEC-028~037）、specs/requirements.json（0.2.0；RQ-017、INV-013~016）、specs/contracts/openapi.json（0.4.0）、specs/acceptance.json（0.3.0；AC-001/005/013 改写，AC-701~719、AC-406 新增）、specs/slices.json（SLC-007；SLC-005 加 AC-406）、specs/slices/007-accounts-and-direct-entry.md（新）、specs/slices/001-family-access.md、specs/domain.md、specs/product.md、specs/workflow.md、specs/tasks.json（TASK-013~015）、tools/check_specs.py（幂等豁免规则）、tools/tests/test_check_specs.py（3 个新用例）；人读文件 README.md 与 changes/proposals/011-… 的状态行。
- 规约摘要（`python3 tools/check_specs.py --digest`）：`729d46ad77c88e282eb6760c1cd3ee1081d79c05691f06a89a4d5bb2383dad50`
- 任务定义摘要（`--task-digest`）：`514b1fd61bf2394c202cc27e3f653a2013429e49c0ac51773777402eaa22ccc9`
- `python3 tools/check_specs.py`：58 条「证据规约快照过期」（TASK-001~012 的既有证据，预期内）加 SLC-001/002/006 的「就绪审查缺失或过期」「任务定义已变化」（各 2 条，重绑前预期内）；没有结构、引用、示例或新操作规则方面的错误。
- 契约语义增量核对：把 HEAD（a0d3aa4）与新 openapi.json 逐键比较，差异恰为 8 个新路径、13 个新 schema、2 个新参数、2 个新响应、Error.code 枚举 10 → 14、createFamily 的 409 引用与 x-invariants、info/bearerAuth/Unauthenticated 的描述、tags/x-slices/x-idempotency；其余 25 个操作逐键不变。git 的行差异里 components 段显示为大段增删，是对齐假象，不是内容变化。
- 检查器自测（本批只跑与规则相关的用例；基线用例 `test_baseline` 在证据重取完成前必然失败）：新增 test_idempotency_exemption_is_narrow、test_anonymous_entry_is_post_only、test_anonymous_create_needs_forbidden_and_rate_limited（后者在自审修订中改写为 test_anonymous_post_must_be_listed），加上既有的 test_anonymous_operation、test_broken_openapi_reference、test_invalid_example、test_dangling_requirement、test_missing_coverage、test_task_cannot_start_with_open_decision、test_task_dependency_blocks_start、test_done_evidence_binds_task_scope、test_tasks_json_structure_is_pinned、test_check_tool_change_spec_hash，共 13 个全部通过（全量自测待实现收口时重跑）。

自审修订（2026-12-21，基于 9d4fbfc；修订点见第 8 节表）：

- 文件：specs/requirements.json（INV-016）、specs/decisions.json（DEC-034 第 (3) 条）、specs/contracts/openapi.json（registerAccount 取消幂等键与 409、login 描述、addMember 201 改 oneOf 并删 MemberOrInvite、成员上限与排序、若干描述）、specs/acceptance.json（AC-702/711/712 改写；AC-720、AC-721 新增）、specs/slices.json 与 specs/tasks.json（AC-720、AC-721 归 SLC-007 与 TASK-013）、specs/slices/007-accounts-and-direct-entry.md、specs/domain.md、tools/check_specs.py、tools/tests/test_check_specs.py。
- 规约摘要：`8fc9400615063582052f0c249f3c8c273fb890ca7bdf813eb288402196f16939`
- 任务定义摘要：`47e1b2d70e3aa8eabf6be5c3c3b6ab6a1b8669f6c870c1b4433737ce12ab7029`
- `python3 tools/check_specs.py`：仍是 58 条「证据规约快照过期」加 SLC-001/002/006 各 2 条就绪记录过期，没有其他错误（registerAccount 去掉 409 与幂等键后由新的豁免规则放行）。
- 检查器全量自测 39 个，37 个通过；失败的 2 个是依赖基线全绿的 `test_baseline` 与 `test_task_status_evidence_note_change_keeps_digest_and_review`，原因仍是上述 64 条预期的过期项，证据重取后应恢复。

检查器加固（2026-12-21，基于 94db1fa；SA-11）：

- 文件：tools/check_specs.py（security 形状规则）、tools/tests/test_check_specs.py（test_security_shape_is_pinned）
- 规约摘要（`python3 tools/check_specs.py --digest`）：`dbf04d223b1f2781f5064fc53b51b2415a855f89b3b9dd32e7e7896477f3d410`；任务定义摘要不变（`47e1b2d7…`）
- `python3 tools/check_specs.py`：仍是 58 条「证据规约快照过期」加 SLC-001/002/006 各 2 条就绪记录过期，没有其他错误
- 检查器自测（与规则相关的用例）：test_security_shape_is_pinned、test_anonymous_operation、test_anonymous_entry_is_post_only、test_anonymous_post_must_be_listed、test_idempotency_exemption_is_narrow 全部通过
- 规约摘要不变（`dbf04d22…`，本批只改检查器与自测）

规约补充（2026-12-21，基于 d757a4b；SA-12）：

- 文件：specs/contracts/openapi.json（26 个已认证操作补 403 Forbidden 引用：createFamily、createPatient、listPatients、getPatient、createUploadSession、getUploadSession、cancelUploadSession、completeUpload、listDocuments、getDocument、updateDocument、deleteDocument、getOriginalContent、restoreDocument、requestRecognition、confirmObservations、createObservation、dismissObservation、listDuplicateSuggestions、confirmDuplicate、removeDuplicate、listIndicators、getIndicatorResults、listFollows、followIndicator、unfollowIndicator）、specs/slices/007-accounts-and-direct-entry.md（授权顺序后写明契约约定）、tools/check_specs.py（须改密放行清单 + 已认证操作必须声明 403）、tools/tests/test_check_specs.py（test_authenticated_operations_declare_forbidden）
- 规约摘要（`python3 tools/check_specs.py --digest`）：`562642978141da5a6e7b35de1a97be291709de75fc8a9d8443c7bb8bc38583de`；任务定义摘要不变（`47e1b2d7…`）
- `python3 tools/check_specs.py`：仍是 58 条「证据规约快照过期」加 SLC-001/002/006 各 2 条就绪记录过期，没有其他错误
- 检查器自测（与规则相关的用例）：test_authenticated_operations_declare_forbidden、test_security_shape_is_pinned、test_anonymous_operation、test_anonymous_entry_is_post_only、test_anonymous_post_must_be_listed、test_idempotency_exemption_is_narrow 全部通过（170 秒）
- 契约增量核对：逐操作比较 d757a4b 与本批的 openapi.json，差异恰为上述 26 个操作各新增一个 `403` 响应（都引用 #/components/responses/Forbidden），其余键、schema、示例逐键不变

验收口径补充（2026-12-21，基于 475b164，提交 87e6863；SA-13）：

- 文件：specs/acceptance.json（AC-712 的 when 写明并发提交三次与累计被拒次数）
- 规约摘要（`python3 tools/check_specs.py --digest`）：`f3a847c04aa52d39ca487e4edd0b27d479e37baa6b98c472de98d79282aed7da`；任务定义摘要不变（`47e1b2d7…`）
- `python3 tools/check_specs.py`：仍是 58 条「证据规约快照过期」加 SLC-001/002/006 各 2 条就绪记录过期，没有其他错误
- 翻 ready 干跑（/tmp 一次性副本）：翻后规约摘要预告值 `a5efbb19c1c3550e7cb8fc7ab65b183ac473cab393af6dbe002528a5e3cbcada`，门禁 65 条 = 64 条已知项加「SLC-007 ready审查不可读」
- 检查器自测全量（`python3 -m unittest discover -s tools/tests -p "test*.py"`，656 秒）：41 个用例中只有 `test_baseline` 与 `test_task_status_evidence_note_change_keeps_digest_and_review` 失败——两者都依赖尚未重取的任务证据，证据重取前必然失败；其余 39 个通过

第三轮审查后的修订（2026-12-21，基于 8dafa26；修订点见第 8 节 RR-01~06）：

- 文件：specs/contracts/openapi.json（MemberList 示例与描述、MemberList.items 与 addMember 201 的 oneOf 判别说明、DEC-038 引用）、specs/decisions.json（DEC-038）、specs/acceptance.json（AC-722~725 新增）、specs/slices.json 与 specs/tasks.json（AC-722~725 归 SLC-007 与 TASK-013；TASK-013 依赖 DEC-038）、specs/slices/007-accounts-and-direct-entry.md（AC 范围、DEC-038）、tools/check_specs.py（oneOf 示例逐分支校验）、tools/tests/test_check_specs.py（test_oneof_example_must_match_one_branch）；人读文件 README.md 的状态句。
- 规约摘要（`python3 tools/check_specs.py --digest`）：`d30fa24f78b6f729fc9a7d76d5147431cc58a1677bdc8aba8724aed8698692ce`
- 任务定义摘要（`--task-digest`）：`5052f5038eb6c49f26ac285115d320664971e3987a0db96b5100c50662009f44`（TASK-013 的用例与依赖决策变化）
- `python3 tools/check_specs.py`：仍是 64 条已知过期项（58 条「证据规约快照过期」加 SLC-001/002/006 各 2 条就绪记录过期），没有其他错误；新增的 4 条 AC 都有切片、任务与操作映射。
- 翻 ready 干跑（/tmp 一次性副本）：翻后规约摘要预告值 `629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52`，门禁 65 条 = 64 条已知项加「SLC-007 ready审查不可读」。第三轮审查复现的 a5efbb19… 作废。
- 检查器自测（与规则相关的 6 个用例：test_oneof_example_must_match_one_branch、test_invalid_example、test_authenticated_operations_declare_forbidden、test_broken_openapi_reference、test_missing_coverage、test_anonymous_post_must_be_listed）：全部通过（125 秒）。
- TASK-013 沙箱（/tmp，未入库）：gen-contract 按新 openapi.json 生成 35 个操作；slc007-accounts 集成测试按 AC-722~725 补写 4 条，见 TASK-013 落地时的证据。

第四轮增量复审入库（2026-12-21，提交 b3c4e12）：reviews/016-slc007-readiness-delta.md 与 evidence/slc-readiness-review-chg011-delta.log；`reviews/` 与 `evidence/` 的审查留档不入规约快照，摘要不变（d30fa24f… / 5052f503…）。

收口（2026-12-21，翻 ready、登记与重绑）：

- 文件：specs/slices.json（SLC-007：status ready、review 指针）、specs/slices/007-accounts-and-direct-entry.md（第 3 行状态句）、reviews/007-slice-readiness.json（新建）、reviews/001/002/006-slice-readiness.json（换绑摘要、reviewer 前缀、两条 history）、reviews/017-rebind-chg011.md（新建）、本文件第 8/9 节、evidence/README.md。
- 规约摘要（`python3 tools/check_specs.py --digest`）：`629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52`（与第三、四轮审查员的干跑预告值逐字节一致）
- 任务定义摘要（`--task-digest`）：`5052f5038eb6c49f26ac285115d320664971e3987a0db96b5100c50662009f44`（不变）
- `python3 tools/check_specs.py`（收口时实算，exit 1 仅因下列项）：恰 58 条「证据规约快照过期」（TASK-001~012 的证据绑在旧摘要上），无其他错误——SLC-001/002/006/007 四份就绪记录的摘要、任务定义摘要、范围覆盖与阻断项检查全部通过。

TASK-013 服务端实现与收口（2026-12-21，实现提交 4321cab，审查后修订 9e336f1，证据 fcd33ee，收口见本批之后一提交）：

- 文件（4321cab，23 个 +14521/−442，全部在 services/api/ 与 tests/integration/）：src/db/accounts.ts、src/http/accounts.ts、src/http/members.ts、src/passwords.ts、src/phones.ts、src/ratelimit.ts、scripts/reset-password.mjs、tests/integration/slc007-accounts.test.mjs（新）；auth.ts、contract.ts、errors.ts、index.ts、app.ts、routes.ts、migrations.ts（v6 slc007-accounts-sessions-members）、gen-contract.mjs、package.json、README、harness.mjs、slc001/slc002-review/contract 测试（改）。修订 9e336f1：members.ts（addMember 咨询锁）、migrations.ts 注释、slc007-accounts.test.mjs 三处断言、本记录 §6、tasks.json note。
- 规约摘要（`python3 tools/check_specs.py --digest`）：`629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52`（不变：实现与证据都不在规约快照内）；任务定义摘要（`--task-digest`）：`5052f5038eb6c49f26ac285115d320664971e3987a0db96b5100c50662009f44`（不变：TASK-013 的 status/evidence/note 是操作性字段）
- 代码摘要（`--code-digest TASK-013`，与 TASK-001/003/004/009/010 同路径同值）：4321cab → `a45b52f2bbdc3da3e882322b53622aa9952d161b3b2c12ff255e2681be4dddfc`；9e336f1 → `dee8247284e3f5127b9bf9f92add5bad6c22862a06e96ab4c83ee4afb7313492`
- 证据运行（干净检出 /tmp/fh-clean-t013 @9e336f1，运行前与构建后 git status 干净、生成物逐字节未变）：npm ci ×2 → build → 契约 5/5 → 集成 88/88（slc001 15、slc002 12、slc002-review 16、slc007-accounts 19、slc006-* 8/6/6/4/2），日志 evidence/task-013-contract.log / task-013-integration.log（EV-TASK-013-CONTRACT / EV-TASK-013-INTEGRATION，cases = AC-701~713、AC-720~725）。@4321cab 的首轮运行（55ea9e6）已被覆盖。
- 修订的变异验证（主代理，工作树内，未入库；审查员在克隆独立复现）：去 addMember 锁 → AC-722 红 [201,201,201]；去限流 IP 分支 → AC-704 红第 31 次 401≠429；放行清单去 logout → AC-709 红登出 403。
- `python3 tools/check_specs.py`（收口后实算，exit 1 仅因下列项）：恰 28 条「证据规约快照过期」（Android 七任务 TASK-002/005/006/007/008/011/012 各 4 条，绑在旧摘要上，待 TASK-014/015 后重取），无其他错误；「缺当前代码证据」0 条。
