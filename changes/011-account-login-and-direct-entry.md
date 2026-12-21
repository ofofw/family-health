# CHG 011 账号登录与直接进入（SLC-007）

- 日期：2026-12-21（用户决定的原话与时间戳见第 2 节）
- 触发：用户（App 直接进入、服务地址写死、手机号 + 密码注册登录、一个手机号属于一个家庭；对三项产品选择回复「按建议」）；工程（把已确认的提案落为规约）
- 性质：DEC-005 由 DEC-029 取代；新增 DEC-028~037（用户 6 条、工程 4 条）、RQ-017、INV-013~016；契约 0.3.0 → 0.4.0（9 个新操作，createFamily 增加单家庭前提）；新增 AC-701~719 与 AC-406，改写 AC-001/005/013 的给定；新增 SLC-007 与 TASK-013~015；检查器增加「幂等豁免」规则。不扩大首版范围：登录是首版 App 进入家庭的必经入口，仍无短信、无离线
- 状态：规约批次已落（SLC-007 为 specified）；就绪审查、证据重绑与独立审查见第 7、8 节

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
3. 注册只对两种情况开放：服务器还没有家庭；手机号在管理员的待注册名单里。其余 403 REGISTRATION_CLOSED（INV-014）。`canCreateFamily` 当且仅当服务器还没有家庭。
4. createFamily 增加前提：服务器已有家庭或调用账号已有有效资格时 409 STATE_CONFLICT（INV-013）。
5. 管理员可列出成员、添加手机号（未注册得到待注册项；已注册则直接恢复资格）、移除成员或待注册项（唯一管理员不能移除自己）、为成员重置密码。普通成员 403，非成员 404。
6. 被重置过密码的账号登录后必须先改密码：除 getCurrentAccount、changePassword、logout 外一律 403 PASSWORD_CHANGE_REQUIRED。
7. 登录与注册失败限流：同一手机号 10 分钟 5 次、同一来源 IP 10 分钟 30 次失败后 429，即使密码正确（DEC-034）。
8. Android：本地会话用 Keystore 密钥加密保存；启动先调用 getCurrentAccount，有有效资格就直接进家庭档案页，不闪登录页；任一 401 清除会话回登录页并提示「登录已失效，请重新登录」；强制改密页没有跳过入口（DEC-037）。
9. 新增 AC-701~719（服务端 13 条、Android 6 条）与 AC-406（模拟器验收）；登记 TASK-013（服务端）、TASK-014（Android）、TASK-015（模拟器验收）。AC-001/005/013 的给定按新前提改写，期望不变弱：AC-005 的「同时属于 A/B」账号改为只能由数据库夹具写入；AC-013 改用 createPatient 行使（createFamily 今后每个账号只能成功一次）。
10. 检查器：`security: [{}]` 的显式匿名 POST 只允许登录/注册这类入口；`x-idempotency.exempt` 可豁免幂等键，但豁免项必须显式匿名、返回 200、不返回 201 并写明理由；匿名的创建入口改为必须声明 403 与 429（没有 401/404 可言）。

## 4. 影响的RQ、INV、SLC、operationId、AC、TASK

- RQ：新增 017（用户原话，user_confirmed）；002 在 SLC-007 的成员管理用例里行使。
- INV：新增 013（单家庭归属）、014（注册与成员管理受控）、015（凭证不外泄）、016（会话可撤销）；SLC-007 另行使 001、008。
- SLC：新增 SLC-007（specified，待就绪审查）；SLC-001 的 createFamily 细化（范围文字、AC-001/005/013）；SLC-005 增加 AC-406。
- operationId：新增 registerAccount、login、logout、getCurrentAccount、changePassword、listMembers、addMember、removeMember、resetMemberPassword；createFamily 的 409 由仅幂等冲突扩为含 STATE_CONFLICT；`Error.code` 枚举增加 FORBIDDEN、REGISTRATION_CLOSED、PASSWORD_CHANGE_REQUIRED、RATE_LIMITED；`Unauthenticated`、`bearerAuth` 的描述改写。其余 25 个操作的结构不变。
- AC：新增 AC-701~719、AC-406；改写 AC-001、AC-005、AC-013。
- TASK：新增 TASK-013、014、015（planned）。

## 5. 是否改变共享/删除/费用/首版范围及已有授权依据

- 共享语义：INV-001（家庭隔离）与 INV-008（资格实时校验）不变；成员管理是新的仅管理员操作，普通成员 403、非成员 404，不新增跨家庭通道。手机号对管理员完整显示（辨认成员所需），对普通成员不显示（listMembers 仅管理员）。
- 删除语义：无。移除成员只把资格置为 removed，账号、患者、资料与个人关注项都保留；与回收站 30 天规则（DEC-017）无关。
- 费用：无。scrypt、随机数、摘要都是本地计算，不调用任何外部服务；凭 AGENTS.md 第 8 条，仓库与安装包里没有任何外部服务凭证。
- 首版范围：不扩大。登录是进入家庭的必经入口，RQ-017 由用户原话确认；仍无短信验证码、无离线病历、无家庭切换。
- 已有授权依据：用户 2026-12-19、2026-12-21 原话与「按建议」。设备口径沿用 DEC-011/022/023/024/025：AC-406 是模拟器用例，由用户触发，测试侧只报告不提交；AC-401 仍是真机门槛。

## 6. 数据迁移、兼容、异步任务与回退影响

- 迁移只增不改：`accounts` 增加可空列（手机号、称呼、密码哈希、须改密标记；手机号上建部分唯一索引），新表 `sessions`、`member_invites`。既有行都是测试夹具账号，没有手机号和密码，不能登录，其会话继续由夹具直接写数据库。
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

待填：SLC-007 就绪审查（含 SLC-001 增量）与 SLC-001/002/006 重绑复核。

## 9. 当前文件快照及执行证据

规约批次（2026-12-21，基于 a0d3aa4）：

- 文件：specs/decisions.json（DEC-005 → superseded；新增 DEC-028~037）、specs/requirements.json（0.2.0；RQ-017、INV-013~016）、specs/contracts/openapi.json（0.4.0）、specs/acceptance.json（0.3.0；AC-001/005/013 改写，AC-701~719、AC-406 新增）、specs/slices.json（SLC-007；SLC-005 加 AC-406）、specs/slices/007-accounts-and-direct-entry.md（新）、specs/slices/001-family-access.md、specs/domain.md、specs/product.md、specs/workflow.md、specs/tasks.json（TASK-013~015）、tools/check_specs.py（幂等豁免规则）、tools/tests/test_check_specs.py（3 个新用例）；人读文件 README.md 与 changes/proposals/011-… 的状态行。
- 规约摘要（`python3 tools/check_specs.py --digest`）：`729d46ad77c88e282eb6760c1cd3ee1081d79c05691f06a89a4d5bb2383dad50`
- 任务定义摘要（`--task-digest`）：`514b1fd61bf2394c202cc27e3f653a2013429e49c0ac51773777402eaa22ccc9`
- `python3 tools/check_specs.py`：58 条「证据规约快照过期」（TASK-001~012 的既有证据，预期内）加 SLC-001/002/006 的「就绪审查缺失或过期」「任务定义已变化」（各 2 条，重绑前预期内）；没有结构、引用、示例或新操作规则方面的错误。
- 契约语义增量核对：把 HEAD（a0d3aa4）与新 openapi.json 逐键比较，差异恰为 8 个新路径、13 个新 schema、2 个新参数、2 个新响应、Error.code 枚举 10 → 14、createFamily 的 409 引用与 x-invariants、info/bearerAuth/Unauthenticated 的描述、tags/x-slices/x-idempotency；其余 25 个操作逐键不变。git 的行差异里 components 段显示为大段增删，是对齐假象，不是内容变化。
- 检查器自测（本批只跑与规则相关的用例；基线用例 `test_baseline` 在证据重取完成前必然失败）：新增 test_idempotency_exemption_is_narrow、test_anonymous_entry_is_post_only、test_anonymous_create_needs_forbidden_and_rate_limited，加上既有的 test_anonymous_operation、test_broken_openapi_reference、test_invalid_example、test_dangling_requirement、test_missing_coverage、test_task_cannot_start_with_open_decision、test_task_dependency_blocks_start、test_done_evidence_binds_task_scope、test_tasks_json_structure_is_pinned、test_check_tool_change_spec_hash，共 13 个全部通过（全量自测待实现收口时重跑）。
