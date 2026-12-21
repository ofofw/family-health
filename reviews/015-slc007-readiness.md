# CHG-011 / SLC-007 就绪独立审查（reviews/015）

- 审查人：独立审查委派（claude-sonnet-5-5，与规约编写者相互独立）
- 审查时间：2026-12-21
- 性质：只读审查。除本文件与 `evidence/slc-readiness-review-chg011.log` 外未改动任何文件；变异试验全部在 /tmp 一次性副本上进行，副本用后已删除。

verdict: ready
rebind: SLC-001 rebind_ready；SLC-002 rebind_ready；SLC-006 rebind_ready
blocking: 0
findings: IR7R-01 MemberList 的 schema 级示例把同一账号写成 admin 与 member 两条有效成员、违反单家庭归属，属示例数据错误（low，非阻断）；IR7R-02 README 状态句仍写「DEC-005（登录方式）…仍 open」，与 decisions.json 的 DEC-005=superseded 矛盾（low，非阻断）；IR7R-03 成员与待注册项合计上限 200 这一工程选择只在切片与契约出现、未按先例登记 decisions.json（low，非阻断）；IR7R-04 addMember 的三种 409、resetMemberPassword 对自己的 422、login/addMember 的字段 422、logout 重复登出 401 均为有定义无用例的失败语义（medium，非阻断）；IR7R-05 检查器示例校验对 oneOf schema 空转，oneOf 示例本次已用 ajv 8 全量补验通过（info，非阻断）；IR7R-06 addMember 201 与 MemberList.items 的 Member|MemberInvite oneOf 无 discriminator，代码生成物会得到无判别联合类型、对本案手写客户端无实际影响（info，非阻断）；IR7R-07 会话无数量上限与固定有效期，login 每次成功新签发、旧会话不撤销，活跃会话数可无界增长（info，非阻断）。

## 一、所审对象与实测摘要

- 所审 HEAD：`8dafa2685e655585143d919f49f9a29be929d98d`（工作区干净，与任务描述一致）。
- SPEC 摘要实测（`python3 tools/check_specs.py --digest`）：`f3a847c04aa52d39ca487e4edd0b27d479e37baa6b98c472de98d79282aed7da` —— 与主代理实测值一致。
- TASK-DEFS 摘要实测（`--task-digest`）：`47e1b2d70e3aa8eabf6be5c3c3b6ab6a1b8669f6c870c1b4433737ce12ab7029` —— 与主代理实测值一致。
- `python3 tools/check_specs.py`：恰好 64 条已知过期项（58 条「证据规约快照过期」+ SLC-001/002/006 各 2 条「ready审查缺失或过期」「任务定义已变化」），无其他错误 —— 与变更记录 §9 一致。
- 读过的文件：`changes/011-account-login-and-direct-entry.md`、`specs/slices/007-accounts-and-direct-entry.md`、`specs/contracts/openapi.json`（9 个新操作全文、createFamily、x-idempotency、Error、Forbidden/RateLimited/Unauthenticated/StateConflict、12 个新 schema 全部、既有组件差异逐键）、`specs/acceptance.json`（AC-701~721、AC-406、AC-001/005/013 及与 2d2f4b9/a0d3aa4 的逐字段比较）、`specs/requirements.json`（全文）、`specs/decisions.json`（全文）、`specs/tasks.json`（TASK-013~015 与既有任务定义字段对照）、`specs/slices.json`、`specs/domain.md`、`specs/product.md`、`specs/workflow.md`、`README.md`、`specs/slices/001-family-access.md`、`AGENTS.md`、`specs/snapshot-inputs.json`、`tools/check_specs.py`（全文）、`tools/tests/test_check_specs.py`（全文）。
- 运行过的命令：
  - `python3 tools/check_specs.py`（64 条已知项）；`--digest`；`--task-digest`；
  - `python3 -m unittest discover -s tools/tests -p "test*.py" -k security_shape -k anonymous_operation -k post_only -k must_be_listed -k exemption_is_narrow -k declare_forbidden` —— 6 个用例全部通过（279 秒，exit 0）；
  - node + ajv 8.20.0（services/api/node_modules，JSON Schema 2020-12）对契约示例全量校验：154 个示例（components.schemas.examples + 各操作 requestBody/responses 示例 + components.responses 示例）失败 0；
  - /tmp 副本（`git archive HEAD` 导出）上：精简变异 (a)~(e)、翻 ready 干跑；
  - a0d3aa4 与 8dafa26 的 openapi.json / acceptance.json / slices.json / tasks.json / requirements.json / decisions.json 逐键比较脚本；
  - 用例级并发-限流次数核算（AC-702/704/711/712/721 各用例的失败计数与阈值比对，手工核算）。

## 二、SLC-007 就绪审查（主项）

### 2.1 范围、行为、失败语义、契约与验收的一致性

逐项核对了任务要求列出的九个点，全部闭合，未发现两读、矛盾或阻断级缺口：

1. **注册资格与单家庭判定在并发下闭合**：切片 L21~25 给出唯一的资格判定（首个账号 / 待注册名单）、判定顺序（422 → 429 → 403）、事务与「服务器级锁串行化」的线性化边界；「首个账号只此一个：它一直没有建家时，别的手机号也都不能注册」消除了 SA-03 之前的引导期抢注账号状态；AC-720 行使两个方向的并发（并发注册恰一 201、并发建家恰一 201）。AC-720 的建家并发需要两个无资格账号，切片 L61 与 TASK-013 note 都写明只能由夹具直写数据库造出——可行使性有交代。
2. **会话的签发与撤销**：registerAccount/login/changePassword 各签发一个令牌、数据库只存 SHA-256 摘要；logout 只撤销当前会话，changePassword/resetMemberPassword 撤销该账号全部会话且与密码写入同事务（INV-015/016、切片 L13~17、契约 bearerAuth/Unauthenticated 描述、AC-705/709/713 四处一致）。
3. **mustChangePassword 的放行清单与判定顺序**：放行恰为 getCurrentAccount/changePassword/logout（切片 L17、契约 Account.mustChangePassword 描述、检查器 `password_change_allowed` 常量三处一致）；授权顺序 401 → 403 须改密 → 400 → 404 → 403 FORBIDDEN → 422 → 409 → 2xx 写明（切片 L35），AC-709 行使「须改密期间列患者 403 PASSWORD_CHANGE_REQUIRED、改密后 200」。
4. **限流**：计数对象（归一化后手机号 + 来源 IP）、窗口（自首次失败起固定 10 分钟、之后清零）、判定顺序（422 不计数；login 401 / registerAccount 403 各记一次）在切片 L36~37、契约 login/registerAccount 描述与 RateLimited 组件三处一致；同一进程连续执行用例的相互影响在切片「测试口径」写明（负向用例失败次数控制在阈值内或用例间重置计数、限流窗口注入时钟）。逐用例核算：AC-702 的 3 次 403 分摊在两个手机号（≤2 次）；AC-704 的 5 次 401 恰在手机号阈值之内（第 6 次才 429，期望成立）；AC-711 仅 1 次 403 计数（422 全部不计数）；AC-712 累计 4 次被拒 < 5（SA-13 修的正是这个）；AC-721 交替各 4 次 401（单手机号 ≤4，IP 合计 8 < 30）。全部用例在限流规则下可行使。
5. **成员管理失败语义的用例行使**：见发现 IR7R-04——addMember 的三种 409（已是成员 / 已在名单 / 上限 200）、resetMemberPassword 对自己的 422、login/addMember 的字段 422、logout 重复登出 401 有定义无用例；其余失败语义（403/404 权限与可见性、移除自己 409、createFamily 单家庭 409、重置后会话撤销）均有用例行使（AC-706~710）。
6. **登录与注册的不区分口径**：AC-702（注册不透露手机号是否已注册、不透露原密码是否正确、原密码仍可登录 200）与 AC-721（响应体除 requestId 逐字段相同 + 耗时中位数比例断言 + 10ms 下限排除短路实现）把「不可区分」做成了可证伪断言。AC-721 的耗时断言可证伪且不脆弱：10ms 是下限（scrypt N=16384/r=8 在负载下只会更慢），中位数比例（X ≥ A/2）是宽松的非对称检测，不依赖绝对时序。
7. **Android 401 规则与登录/注册自身的 401**：SA-09 修复后切片 L47 写明「除登录、注册以外的任一请求 401」才清会话回登录页；登录页内 401 是登录失败提示（切片 L49 的注册被拒→登录一次→401 留在注册页分支），两处无冲突。AC-716 行使运行中 401。
8. **部署前提**（开放注册期抢注、无接管接口、清库重来）在切片「部署前提」如实声明且标明不是验收项——与 DEC-032 的直接后果一致，无隐瞒。
9. **「重复提交不产生第二个资源靠天然唯一键」**：归一化手机号唯一（部分唯一索引口径在变更记录 §6）、AC-712 以顺序+并发提交行使「账号数始终为 1」。检查器注释如实声明它不验证此性质、由就绪审查核对——本审查确认闭合。

### 2.2 每条 AC 的可证伪性与映射

- AC-701~721（21 条）逐条核对：given/when/then 完整、可观察、可证伪；operations 全部指向存在的操作（脚本核对通过，检查器亦核对）；requirements/invariants 映射合理（RQ-017/RQ-002，INV-013~016/INV-001/INV-008/INV-014/INV-015）；kind 恰当（AC-712/720/719/406 boundary、AC-702/704/705/707/708/710/711/716/721 negative、其余 positive）；evidence 均为空、status 均为 specified。
- SLC-007 的 6 个不变量在 ready 检查下均有 positive+negative 用例（INV-013: AC-701/710；INV-014: AC-701/702/707；INV-015: AC-703/704/711；INV-016: AC-709/705/713/716；INV-001: AC-706/707/708/721；INV-008: AC-708/709/714）；10 个操作各有本切片验收；切片含反例。干跑翻转 ready 后门禁仅多出「审查记录不可读」一条，证明结构检查全部可过（见第十节）。
- 「有定义无用例」的失败语义：IR7R-04（medium，非阻断，清单见发现条目）。

## 三、§8 自审修订表 SA-01~13 逐项独立核对

不采信表内说法，逐项以当前 HEAD 文本与命令输出为证：

| 编号 | 结论 | 依据（本审查独立取得） |
| --- | --- | --- |
| SA-01 登出只撤销当前会话 | 成立 | requirements.json INV-016「登出使当前会话失效；修改或重置密码后，该账号的全部会话令牌失效」；decisions.json DEC-034(3)「登出…只撤销发出请求的会话」；切片 L15；契约 logout 描述「同一账号在其他设备上的会话不受影响」；AC-705「T1 立即 401，T2 仍可用」。五处一致 |
| SA-02 注册取消幂等键，消除旧请求换发令牌的重放路径 | 成立 | registerAccount 无 Idempotency-Key 参数、无 409、201 头无 Idempotency-Replayed；x-idempotency.exempt 理由写明「不设幂等键，也就没有凭旧请求换发令牌的重放路径」；重复注册得 403 后唯一令牌获取路径是 login，而 login 需当前密码——密码被本人修改或管理员重置后旧密码失效，绕过 INV-016 与登录限流的路径闭合。检查器豁免规则与 test_anonymous_post_must_be_listed 钉住 |
| SA-03 注册资格统一「首个账号」 | 成立 | 切片 L21/L23、INV-014、domain.md、契约 registerAccount 描述四处均为「首个账号（在它之前没有任何账号）」；CurrentAccount.canCreateFamily「当且仅当服务器上还没有任何家庭」与「首个账号未建家时别人不能注册」组合后两表述等价（该窗口内最多只有一个账号）；AC-702 行使「A 已注册未建家时 B 403」 |
| SA-04 已注册与未添加同为 403 REGISTRATION_CLOSED | 成立 | 契约 registerAccount 描述与 Forbidden 组件描述、切片 L21、AC-702（三次 403 响应码与消息相同；最后用原密码登录 200 证明账号未被改动）、AC-711 第一步（归一化变体同样 403）一致 |
| SA-05 login 判定顺序与限流计数口径 | 成立 | 切片 L36~37、契约 login/registerAccount 描述、RateLimited 组件描述三处一致：422 → 429 → 401/403；422 不计数；按归一化手机号计数 |
| SA-06 新增 AC-720/721 | 成立 | 两 AC 存在、归 SLC-007 与 TASK-013、given/when/then 完整（AC-720 并发恰一性、AC-721 不泄露） |
| SA-07 契约描述与结构不一致修正 | 成立 | RegisterCreate.displayName「注册时填写，首版不提供修改」；PasswordChange.currentPassword「错误时 422…指向 currentPassword」；addMember 201 为 oneOf [Member, MemberInvite] 且 MemberOrInvite 已删（9d4fbfc 中存在 2 处、8dafa26 为 0）；canCreateFamily 说明指向 DEC-032 与「首个账号建成家庭之前」 |
| SA-08 匿名 POST 必须登记豁免、豁免项必要响应收紧 | 成立 | 检查器 L232~244；test_anonymous_post_must_be_listed（未登记报错、登记后放行、缺 429/403 报错）通过；变异 (c) 实测「createFamily 匿名入口必须登记幂等豁免」 |
| SA-09 Android 401 规则排除登录/注册、注册被拒恢复路径 | 成立 | 切片 L47「除登录、注册以外的任一请求 401」；L49「注册被拒时先登录一次…401 则留在注册页提示」 |
| SA-10 成员上限/排序/joinedAt 含义/部署前提 | 成立 | MemberList 描述与 maxItems 200、addMember 描述 409、Member.joinedAt「当前这段有效资格的开始时间」；切片 L31 与「部署前提」节 |
| SA-11 security 形状钉死 | 成立（已独立验证） | 检查器 L222~224 只接受恰为全局认证要求或恰为 [{}]；test_security_shape_is_pinned（OR 两种顺序、双空、空数组 × 已登记/未登记操作）通过；变异 (a)(b)(d) 实测分别报「security 只能是全局认证要求或 [{}]」(a/b) 与形状错误+「意外允许匿名」(d)；(c) 证明 [{}] 未登记豁免仍被抓。SA-11 前的逃逸路径（OR/空数组匿名 POST 带幂等键绕过登记）闭合 |
| SA-12 26 个已认证操作补 403 + 检查器放行清单 | 成立（有保留，见下） | 逐键比较 a0d3aa4 → 8dafa26：既有 26 个操作差异恰为各新增一个 403（引用形状集合唯一，均为 `#/components/responses/Forbidden`），除 createFamily 另有 409 ref（IdempotencyConflict → WriteConflict，覆盖 STATE_CONFLICT）、description、x-invariants（+INV-013）外无其他变化；检查器放行清单恰为 {getCurrentAccount, changePassword, logout}（L196），与切片 L35、契约 Account.mustChangePassword 描述一致；要求其余已认证操作声明 403（L247~248）；清单引用不存在操作报错（L253~254 + 测试）。test_authenticated_operations_declare_forbidden 通过；变异 (e) 实测「listPatients 缺必要响应」。保留：服务端真实实现属 TASK-013，本审查只能核对契约与切片、检查器清单的互相一致（主代理的沙箱集成测试不在仓库，无从核对其存在与内容） |
| SA-13 AC-712 写明并发次数与累计被拒次数 | 成立 | AC-712 when「连续提交注册两次，再并发提交同一注册三次（累计 4 次被拒，低于 DEC-034 的阈值）」；核算：2 顺序 + 3 并发 = 5 次提交、1 次 201 + 4 次 403，4 < 5（手机号阈值）且 4 < 30（IP 阈值），「随后登录 200」的期望不再依赖未写明的次数 |

## 四、契约逐操作核对（含 SA-12 的 403 与幂等豁免清单）

- **9 个新操作**逐个核对 responses、参数、schema、示例：registerAccount（201/400/403/422/429/503，匿名 [{}]，无幂等键）、login（200/400/401/422/429/503）、logout（200/400/401/404/422/503，DELETE 必要响应齐）、getCurrentAccount（GET 必要响应齐）、changePassword（PUT 必要响应齐）、listMembers/addMember/removeMember/resetMemberPassword（403 FORBIDDEN 与 404 NOT_FOUND 语义在描述中分列；removeMember 409 用 StateConflict、addMember 409 用 WriteConflict，均覆盖 STATE_CONFLICT）。全部满足检查器必要响应矩阵。
- **SA-12 的 403 清单**：26 个既有操作各加一个 403（同一 Forbidden 引用）；放行清单恰为 getCurrentAccount/changePassword/logout，匿名两入口不要求 403。检查器清单与切片「失败语义与授权顺序」的约定一致。变更记录 §9 声称的「26 个」与实测一致。
- **幂等豁免清单**：恰为 login 与 registerAccount 两条，理由均成立。注册不用幂等键后，服务端不缓存注册请求与响应，不存在「凭旧请求换发令牌」的重放路径（SA-02 闭合，见第三节）；login 豁免的理由（重试只是多签发令牌、无同一性对象）成立。契约里不再有第三个匿名 POST（security 形状规则 + 变异证明）。
- **addMember 201 的 oneOf**：Member|MemberInvite 结构合法、两个示例各自通过 ajv 2020-12 校验；无 discriminator（IR7R-06，info）。本案客户端为手写 Kotlin/TS，不受影响；若将来引入代码生成器需注意。
- **403 三种 code 合用一个 Forbidden 响应**：自洽。组件描述列出三种 code 及各自的产生条件；每种 code 的适用操作由各操作描述与切片界定（REGISTRATION_CLOSED 仅 registerAccount，PASSWORD_CHANGE_REQUIRED 仅已认证非放行操作，FORBIDDEN 仅成员管理）；客户端按 code 分支，未见到的分支是死分支，无害。三个示例值均通过校验。
- **示例校验**：检查器自带校验通过（64 条错误中无示例错误）；其 sample() 对 oneOf 不做分支校验（IR7R-05），故另用 ajv 8.20.0（2020-12）全量校验 154 个示例，失败 0。两轮审查员中断前声称的「ajv 全量校验」本审查独立复现。
- **契约与切片的一致性**：判定顺序、限流、会话撤销、放行清单、成员上限 200、排序、joinedAt 含义、addMember 三种 409、removeMember 的 404/403/409、resetMemberPassword 的 404/403/422 在两份文件间无矛盾；归一化规则（DEC-035）与 `^1\d{10}$` pattern、SessionInfo 的 43 字符 base64url pattern 一致。

## 五、决策归类核对（DEC-028~037）

- **用户决策 DEC-028~033**：均有 §2 原话依据（DEC-028/029/030 直接引 2026-12-19/21 原话；DEC-031/032/033 依据提案三项选择 + 「按建议」），决定内容未越出原话：DEC-028 的「安装包里没有任何修改服务地址的入口」是「写死在安装包里 + 直接进入」的直接蕴含；DEC-032 的「首个账号只此一个、没建家时别人不能注册」是「第一个注册的账号创建家庭并成为管理员；此后只有管理员添加过的手机号才能注册」的直接蕴含。DEC-005 标 superseded 并注明由 DEC-029 取代 ✓。
- **工程决策 DEC-034~037**：均在用户决定之内（DEC-029~033 的实现层）、各自写明可逆方式。逐项评估任务点名的五个争议项，**结论：均无需升级为用户决策**——
  1. 限流阈值（5 次/10 分钟手机号、30 次/10 分钟 IP）：纯安全防护参数，一家人规模下余量大，不改变正常使用路径，可逆（DEC-034 写明「算法、参数与阈值都是实现细节」）；
  2. 登录失败不区分账号是否存在：防账号枚举的安全基线，不改变用户可见的成功路径与失败码（401）；
  3. 注册被拒不区分已注册/未添加：同上（403 同码同消息），且 Android 文案把两种可能都告诉用户，不损失可用性；
  4. 成员上限 200：一家人规模的展示上限，可逆——但登记口径有缺口（IR7R-03，low）：同类上限（关注 50 项、结果 1000 条）都登记在 decisions.json，此项只在切片与契约；
  5. 注册不设幂等键：SA-02 的安全修复，消除重放换发路径，可逆。
- AGENTS.md 规则 2 的升级条件（改变共同可见、删除语义、外部付费、首版范围）无一项被这五个选择触发。

## 六、任务定义核对（TASK-013~015）

- **TASK-013**：allowed_paths [services/api/, tests/integration/] 与切片任务节一致；required_evidence [contract, integration, independent_review] 含运行层与独立审查（检查器门槛规则通过）；depends_on 空合理（TASK-001/003/004/009/010 已 done，无未完成前置）；blocking_decisions 含 DEC-029~035（用户+工程全部相关项）与 DEC-004/010；cases 恰为服务端 15 条（AC-701~713、720、721）。
- **TASK-014**：allowed_paths [apps/android/, tests/android/]；cases 恰为 Android 6 条（AC-714~719）；depends_on [TASK-013, TASK-011]（TASK-011 done）；blocking_decisions 含 DEC-028/029/030/036/037 与既有 DEC-006/008。
- **TASK-015**：cases [AC-406]；required_evidence [device, independent_review]；depends_on [TASK-014]；blocking_decisions [DEC-006/008/011/023/024] 与 TASK-007/008 逐字段同构（对照核实）；设备口径符合 DEC-011/022~025：AC-406 给定写明模拟器环境与来源标注要求、normal 模式、不冒充 AC-401；note 写明用户触发、测试侧只报告不提交（DEC-025）、设备运行器用全新服务器凭 UI 走真实注册建家。AC-406 归属 SLC-005 名下（outline）与 AC-403/404 的既有口径完全一致（TASK-007/008 同构），检查器不因此产生错误。
- 既有 12 个任务的定义字段（title/slice/requirements/cases/allowed_paths/required_evidence/depends_on/blocking_decisions）在 a0d3aa4 → 8dafa26 之间零变化（脚本核对）；94db1fa 只改 TASK-013 的 note（运行态，不进任务定义摘要）——与其提交说明一致，`--task-digest` 在 d757a4b 前后不变的记录与实测相符。
- requirements.json：仅新增 RQ-017 与 INV-013~016，既有条目零变化。

## 七、检查器与自测（含 /tmp 精简变异）

- **精简变异 (a)~(e)**（每个变异独立干净副本，用副本自身的 tools/check_specs.py；非目标错误已过滤，副本因缺代码目录多出的「缺当前代码证据」类噪音不在此列）：
  - (a) login security = `[{bearerAuth}, {}]` → `FAIL: login security 只能是全局认证要求或 [{}]`（附带：豁免只允许显式匿名、缺必要响应——均为同一根因的连锁报错）✓
  - (b) createFamily security = `[{bearerAuth}, {}]` → `FAIL: createFamily security 只能是全局认证要求或 [{}]` ✓
  - (c) createFamily security = `[{}]` → `FAIL: createFamily 匿名入口必须登记幂等豁免` ✓
  - (d) listPatients security = `[]` → `FAIL: listPatients security 只能是全局认证要求或 [{}]` + `FAIL: listPatients 意外允许匿名访问` ✓
  - (e) 删 listPatients 的 403 → `FAIL: listPatients 缺必要响应` ✓
  - 五项全部按预期报错，无一项静默通过。第二轮审查员中断前指出的绕过（OR 写法 / 空数组匿名 POST 带幂等键逃过豁免登记）经此验证已闭合。
- **自测点名子集**：6 个用例（security_shape_is_pinned、anonymous_operation、anonymous_entry_is_post_only、anonymous_post_must_be_listed、idempotency_exemption_is_narrow、authenticated_operations_declare_forbidden）全部通过。三个新用例确实钉住对应规则：test_security_shape_is_pinned 覆盖 4 种非法形状 × 两个操作并断言合法形状不误报；test_authenticated_operations_declare_forbidden 覆盖删 403 报错、4 个放行/匿名入口不要求 403、放行清单引用不存在操作报错；test_anonymous_post_must_be_listed 覆盖登记前后行为与豁免必要响应。
- **已知局限**（均非本批引入，不阻断）：检查器 sample() 不校验 oneOf 分支（IR7R-05）；全局 security 若被改为 [{}] 会被各 GET 的「匿名入口只能是 POST」间接抓住（实际不可能静默通过）。

## 八、SLC-001 增量

- **createFamily 单家庭前提与 409**：契约 description 明确两种 409 前因（服务器已有家庭 / 调用账号已有有效资格）+ DEC-032/030 引用；409 引用从 IdempotencyConflict 换为 WriteConflict（组件描述覆盖 STATE_CONFLICT）✓；x-invariants 增补 INV-013 ✓；幂等重放语义（重放重新验证会话与资格、资格被撤销 404）保留且与单家庭前提不冲突（重放的是原 201，不触发 STATE_CONFLICT）✓；AC-710 行使三种账号的 409、AC-720 行使并发建家恰一 201。
- **AC-001/005/013 改写不降期望**（对照 2d2f4b9，即 a0d3aa4 之前的文本；a0d3aa4 提案本身未动 acceptance）：
  - AC-001：given「账号已通过可信认证，无既有家庭」→「账号已注册并登录（会话有效），服务器上还没有家庭」——消除「无既有家庭」的主语歧义（账号级→服务器级），收窄为更精确前提，then 不变 ✓；
  - AC-005：given 把「同时属于 A/B 的账号」从隐含可达改写为「该状态违反 DEC-030，接口不可达，仅由测试夹具写入数据库」——期望 then（统一 404、无写入无泄漏）不变，断言对象（逐项授权）不变，只是把夹具口径写实 ✓；
  - AC-013：从 createFamily 改用 createPatient 行使「不同账号同键不串用」——单家庭语义下「两个账号分别创建家庭」不再可行使（第二个账号 409，AC-710 覆盖），改写是语义演化的必要重定向；「各自获得独立对象、不能回放另一个账号的结果」的核心断言保留 ✓。
- `specs/slices/001-family-access.md` 改动如实（CHG-011 承担登录与成员管理、夹具口径不变、单家庭前提与 409、DEC 引用准确）；「非目标」更新为指向 SLC-007 ✓。

## 九、SLC-002 / SLC-006 重绑复核（逐键比较，rebind_ready）

脚本逐键比较 a0d3aa4 与 8dafa26 的 openapi.json，全部差异清单：

- 新增 9 个操作（SLC-007），删除 0 个；
- 既有 26 个操作（SLC-002/006 范围内的 21 个 + SLC-001 的 4 个 + 共享的 createFamily）各新增一个 403 响应（同一 Forbidden 引用）；除 createFamily 另有 409 ref/description/x-invariants 外**逐键不变**（含参数、请求体、其余响应、tags、x-slice、x-requirements、x-invariants、security、summary）；
- components：新增 12 个 schema（Account、CurrentAccount、LoginCreate、LogoutAck、Member、MemberAdd、MemberInvite、MemberList、PasswordChange、PasswordReset、RegisterCreate、SessionInfo）、2 个参数（AccountId、MemberRef）、2 个响应（Forbidden、RateLimited）；既有 schema 仅 Error.code 枚举 +4（FORBIDDEN、REGISTRATION_CLOSED、PASSWORD_CHANGE_REQUIRED、RATE_LIMITED），其余逐键不变；Unauthenticated/StateConflict 的 description 改写为会话口径并追加新场景枚举（纯描述性）；
- 顶层：info（版本 0.4.0、标题加 SLC-007）、tags（+SLC-007）、x-idempotency（+exempt 两条）、x-slices（+SLC-007）。

对 SLC-002/006 的影响评估：范围内操作仅获得 403 声明（须改密账号调用任何已认证操作的真实行为，SA-12 把契约对齐到服务端语义，不是行为变更）；Error.code 枚举只增（客户端兼容性在变更记录 §6 已说明）；共享组件描述改写不改变任何状态码语义。acceptance.json 中归属 SLC-002/006 的 40 条用例（AC-101~121 与 AC-601~620/104/106）逐字段零变化；slices.json 中两个切片条目逐字节等价。**结论：SLC-002 rebind_ready；SLC-006 rebind_ready**。SLC-001 的增量本身过审（第八节），**SLC-001 rebind_ready**。

## 十、翻 ready 干跑模拟

在 `git archive HEAD` 导出的 /tmp 一次性副本上按任务口径翻转（slices.json 的 SLC-007 status → ready、追加 `"review": "reviews/007-slice-readiness.json"` 为最后一个键、切片文件第 3 行按指定文案替换、其余不变；slices.json 按 `json.dumps(..., ensure_ascii=False, indent=2) + '\n'` 回写，键序核验一致）：

- 翻后规约摘要预告值：`a5efbb19c1c3550e7cb8fc7ab65b183ac473cab393af6dbe002528a5e3cbcada`；任务定义摘要不变：`47e1b2d70e3aa8eabf6be5c3c3b6ab6a1b8669f6c870c1b4433737ce12ab7029`。
- 门禁恰为 65 条 = 64 条已知项 + 1 条 `FAIL: SLC-007 ready审查不可读`。
- 与主代理干跑预告值**一致**。首次尝试曾算出不同值（2636307c…），差异来源已定位：当时的副本用 `cp --parents specs tools evidence reviews` 构造，缺了 specification 清单第一项 `AGENTS.md`；改用完整导出后复现主代理值。此差异是副本构造错误，不是规约问题。

## 十一、发现清单

| 编号 | scope | severity | 阻断 | file:line | 问题与证据 | 建议修法 |
| --- | --- | --- | --- | --- | --- | --- |
| IR7R-01 | SLC-007 | low | 否 | specs/contracts/openapi.json:8917-8931 | MemberList 的 schema 级示例 items 里 accountId=`5f1f0f0e…`、phone=`13900000000` 的「爸爸」出现两条有效成员且 role 分别为 admin 与 member——同一账号两条有效资格违反 INV-013/DEC-030，也与「唯一管理员」事实矛盾（该家庭管理员应是 13800000000 的妈妈，listMembers 操作级示例是对的）。检查器与 ajv 都只逐项校验形状，跨项矛盾不被机械校验捕获 | 把第一条改为管理员妈妈（accountId `78c4b180…`、phone `13800000000`、role admin、joinedAt 04:00:00Z）。属规约快照改动，会更新 SPEC 摘要，随下一批一并处理即可 |
| IR7R-02 | SLC-007 | low | 否 | README.md:34 | 状态句「DEC-005（登录方式）、DEC-007（有效期）仍 open」与 decisions.json 的 DEC-005 status=superseded（由 DEC-029 取代）矛盾；同段前文已写「它把登录方式从未决的夹具改为手机号 + 密码」，前后也不一致。README 是人读文件、不进规约摘要，不影响门禁 | 该句改为「DEC-005 已由 DEC-029 取代（SLC-007）；DEC-007（有效期）仍 open…」 |
| IR7R-03 | SLC-007 | low | 否 | specs/slices/007-accounts-and-direct-entry.md:27、specs/contracts/openapi.json:4159、8893 | 「成员与待注册项合计上限 200（超出 409）」是可逆工程选择，但只在切片、契约与变更记录 §3(11) 出现，未登记 decisions.json；同类上限有登记先例（DEC-026 的 50 项、DEC-027(6) 的 1000 条）。登记口径不一致，非语义问题 | 在 decisions.json 补一条工程决策（或在 DEC-034 内追加一条），注明可逆与调整方式；随后 SPEC 摘要变化按第 7 节口径处理 |
| IR7R-04 | SLC-007 | medium | 否 | specs/contracts/openapi.json:4159（addMember 409×3）、4398（resetMemberPassword 自身 422）、3612（login 422）、4195（MemberAdd 422）、3750（logout 重复登出 401） | 有定义无用例的失败语义：① addMember 的三种 409（已是本家庭有效成员、已在待注册名单、成员+待注册合计满 200）没有任何 AC 行使；② resetMemberPassword「管理员对自己调用 422」无 AC（AC-707 只行使普通成员 403 与非成员 404）；③ login 的字段 422（如空密码）无 AC（AC-704/721 全是合法格式）；④ addMember 的字段 422 无 AC；⑤ logout「重复登出同一令牌得到同样 401、不撤销别的会话」无 AC。这些语义本身无歧义、不会使实现者写出错误行为，故非阻断；但集成测试若只按 AC 编写，上述分支将无运行证据 | 在 TASK-013 的集成测试中补齐这些分支（不必新增 AC 也可在用例内断言），或给 AC-706/708/709 追加 when 步骤行使之；与实现同批交付即可，不影响本就绪审查结论 |
| IR7R-05 | 检查器 | info | 否 | tools/check_specs.py:256-296 | sample() 只处理 type/enum/properties/items 等直连关键字，遇 oneOf 时既不选分支也不报错——oneOf schema 下的示例实际未被校验（addMember 201、MemberList.items、SessionInfo/CurrentAccount 的 membership/family）。文件头已声明「不是完整 OpenAPI 校验器」，本次已用 ajv 8（2020-12）独立全量校验 154 个示例失败 0 作为补偿 | 保持现状可接受；如改进，对 oneOf 逐分支尝试、至少一个分支通过即可。属规约快照文件，改动会更新摘要，建议与 IR7R-01 同批 |
| IR7R-06 | SLC-007 | info | 否 | specs/contracts/openapi.json:4234-4241、8898-8907 | addMember 201 与 MemberList.items 的 Member\|MemberInvite oneOf 无 discriminator；OpenAPI 代码生成器会产出无判别联合类型（按 try-fail 反序列化）。本案 Android 客户端为手写 Kotlin（OkHttp+手动 JSON），TS 侧同样手写，无实际影响；两形状可用 status（active/pending）或 accountId 有无做事实判别 | 可在两个 schema 的 description 补一句判别说明；非必须 |
| IR7R-07 | SLC-007 | info | 否 | specs/slices/007-accounts-and-direct-entry.md:15、specs/contracts/openapi.json:3612 | 会话无固定有效期（明确的设计）且无数量上限：login 每次成功签发新令牌而旧会话不撤销，同一账号活跃会话数可无界增长（sessions 表无清理规则）。一家人规模与 DEC-034 的单实例内存口径下可接受；令牌只存摘要也降低了泄露面 | 如需收紧，属可逆工程选择（如每账号活跃会话上限/最旧挤兑），届时改 DEC-034 与契约描述并重新取证；首版可不处理 |

阻断项：无。判定口径下的三类阻断（使实现者写出错误行为、用例不可证伪、用例互相矛盾）均未出现。

## 十二、SA-13 与限流次数的逐用例核算（附录）

| 用例 | 同手机号失败计数 | IP 失败计数 | 与阈值关系 | 结论 |
| --- | --- | --- | --- | --- |
| AC-702 | B 2 次、A 1 次（分摊） | 3 | < 5 / < 30 | 「A 原密码仍可登录 200」成立 |
| AC-704 | A 5 次 | 5+C 1=6 | 5 恰达手机号计数、第 6 次起 429 | 期望「第六次 429」成立 |
| AC-711 | 1 次 403（422 全不计数） | 1 | < 5 | 无 429 干扰 |
| AC-712 | 4 次 403 | 4 | < 5 | 「随后登录 200」不再依赖未写明次数（SA-13 闭合） |
| AC-721 | X 4 次、A 4 次 | 8 | < 5（单号）/ < 30 | 8 次 401 全部放行，计时断言可行使 |

## 十三、limitations

- 用户原话仅以变更记录 §2 与 DEC-028~033 的文本互证；未调用 t3_thread_read 复核会话线程原文（本次审查未访问该线程，避免超出只读审查范围的额外依赖）。若 §2 引文与原始会话有出入，本审查无法发现。
- 主代理在 /tmp 沙箱起草的服务端实现与集成测试（SA-12/SA-13 的来源）不在仓库内，本审查无法核对其存在与内容，只能核对契约、切片与检查器清单的互相一致。
- 服务端真实行为（401/403 顺序、限流窗口、并发线性化、耗时不可区分）属 TASK-013 实现与集成验证的对象，规约就绪审查不验证实现。
- 检查器自测只跑了点名的 6 个子集用例（任务要求的精简口径）；全量自测的主代理记录（41 个中 2 个因证据未重取而失败）未复跑。`test_baseline` 与 `test_task_status_evidence_note_change_keeps_digest_and_review` 在证据重取前必然失败，未运行。
- 变异清单只做了任务列出的 (a)~(e) 五项，未扩展成全量矩阵；检查器可能存在清单之外的其他逃逸形状（如全局 security 本身被改写的场景），本次仅做了静态推理（间接被 GET 的匿名 POST 检查抓住），未做变异。
- ajv 校验未注册 uuid/date-time 自定义 format（ajv 默认忽略未知 format）；format 与 pattern 校验由检查器的 sample() 补足，两者合并覆盖完整。
- 未读取 services/api、apps/android 等实现代码（本审查是规约审查；重绑复核靠两版规约逐键比较，不涉及代码）。

## 十四、结论

CHG-011 的规约批次与其后的 13 项自审修订经独立复核全部成立；两轮中断审查员留下的两个疑点（登出口径矛盾、检查器匿名/豁免逃逸）分别由 SA-01 与 SA-11 修复且本审查独立验证闭合。范围、行为、失败语义、契约与验收互相一致，SLC-007 具备翻 ready 条件；翻 ready 后的摘要预告值与门禁行为已独立复算确认。七个非阻断发现（0 blocking / 1 medium / 3 low / 3 info）中，IR7R-04 建议随 TASK-013 的集成测试一并补齐，其余可在下一次触碰相应文件时顺手处理。
