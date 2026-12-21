# SLC 007 账号登录与直接进入

状态 ready，表示范围、行为、失败语义、契约与验收已写全并通过独立就绪审查（审查记录路径见 specs/slices.json）；本文不声称任何验收已通过。权威操作见 contracts/openapi.json（tag SLC-007 的 9 个新操作，另细化 SLC-001 的 createFamily），期望结果见 acceptance.json 的 AC-701~725 与 AC-406。用户决定见 DEC-028~033（2026-12-19、2026-12-21 原话），工程选择见 DEC-034~038；实现与证据见 tasks.json 的 TASK-013~015 与 evidence/。变更记录为 changes/011-account-login-and-direct-entry.md（CHG-011），讨论稿为 changes/proposals/011-account-login-and-direct-entry.md。

用户结果：妈妈第一次打开 App 就看到登录页，没有「连接服务」、没有家庭 ID。她用手机号和密码注册，建了一次家庭，从此再打开 App 直接进家庭档案页。她在家庭页把爸爸、奶奶的手机号加进来；爸爸第一次打开时用被添加的手机号注册，注册完直接进同一个家。奶奶忘了密码，妈妈在成员管理里给她设一个新密码，奶奶登录后 App 要她先改成自己的密码。换一部手机登录同一手机号，看到的还是这个家。

范围：registerAccount、login、logout、getCurrentAccount、changePassword、listMembers、addMember、removeMember、resetMemberPassword，以及 createFamily 的单家庭前提。非目标：短信验证码、微信登录、邀请码、自助找回密码、家庭列表与切换、管理员转让、会话固定有效期、离线登录、运行时修改服务地址、注册后修改称呼、比「管理员 / 成员」更细的权限。

## 账号与会话（INV-013、INV-015、INV-016）

账号以归一化后的手机号唯一标识（DEC-035：去首尾空白、空格与连字符，去 +86/86 前缀，须匹配 `^1\d{10}$`；「138 0000 0000」与「+86 138-0000-0000」是同一账号）。密码 8~128 个码点、不得全为空白，服务端不截断、不改写、不要求复杂度。称呼 1~80 个码点且含非空白，供管理员辨认成员。

保存规则（DEC-034）：密码以 scrypt 哈希保存（`scrypt$N$r$p$salt$hash`，N=16384、r=8、p=1，每账号随机盐），不可逆；会话令牌是 32 字节密码学随机数的 base64url（43 字符），数据库只存 SHA-256 摘要，令牌只在签发它的响应里出现一次；密码与令牌明文不写日志、不进幂等响应缓存、不进错误响应。

会话：registerAccount、login、changePassword 各签发一个新令牌。同一账号可在多台设备各持一个会话，互不影响。logout 只撤销发出请求的会话；changePassword 与 resetMemberPassword 在同一事务里把该账号此前的全部会话标记撤销（INV-016）。会话没有固定有效期。内置账号适配器按令牌摘要查未撤销的会话并映射 accountId，取代 `AUTH_ADAPTER_MODULE` 夹具适配器；令牌缺失、不存在或已撤销一律 401，与既有口径一致。

管理员或运维脚本重置过密码的账号 `mustChangePassword=true`：其会话只能调用 getCurrentAccount、changePassword、logout，其余操作 403 PASSWORD_CHANGE_REQUIRED；changePassword 成功后变为 false，并返回新会话的令牌（旧会话连同当前会话全部失效，客户端必须替换本地令牌）。changePassword 必须给出当前密码，错误时 422 VALIDATION_FAILED（violations 指向 currentPassword），密码不变。

## 注册受控与单家庭归属（INV-013、INV-014）

注册判定顺序：字段校验（422）→ 限流（429）→ 注册资格（403 REGISTRATION_CLOSED）。注册资格只有两种：这个账号是服务器上的首个账号（在它之前没有任何账号；它得到 `canCreateFamily=true`，用来创建家庭并成为管理员）；或手机号在该家庭的待注册名单里（管理员用 addMember 添加，DEC-031）。手机号已经注册同样 403 REGISTRATION_CLOSED：与「未被添加」的响应码和消息相同，不透露某个手机号是否已注册，也不透露原密码是否正确。响应丢失后的重试因此也是 403，客户端改用同一手机号与密码登录即可恢复（AC-712）。

首个账号只此一个：它建成家庭之后，新账号只能经待注册名单进入；它一直没有建家时，别的手机号也都不能注册。第一个建成家庭的账号成为管理员；服务器已有家庭后不能再建（createFamily 409 STATE_CONFLICT），一个账号最多一份有效资格（DEC-030）。待注册手机号注册成功时在同一事务里建立 member/active 资格并消耗该待注册项，响应里的 membership 直接指向该家庭。

并发与一致性（判定与写入都在同一事务里，以服务器级锁串行化）：两个手机号并发争做首个账号，恰好一个 201、另一个 403；同一手机号并发注册恰好一个 201（AC-720）。createFamily 的单家庭判定与建家同事务，任何两个并发建家（不同账号或不同幂等键）恰好一个 201。待注册手机号的注册与待注册项的消耗同事务；addMember 与同一手机号的注册并发时，结果只能是「已是成员、没有待注册项」或「注册被拒、稍后重试成功」，不会既有有效资格又留着待注册项。changePassword、resetMemberPassword、logout 对会话的撤销与密码写入同事务，撤销提交之后开始的请求一律 401。

addMember（仅管理员）：手机号未注册 → 返回待注册项（MemberInvite，status=pending）；手机号已注册但当前没有有效资格（例如曾被移除）→ 直接恢复 member/active 并返回 Member；已是本家庭有效成员或已在待注册名单 → 409 STATE_CONFLICT。请求只有 phone，带 Idempotency-Key，同键同载荷重放原 201。成员与待注册项合计不超过 200 条（DEC-038），超出时 409 STATE_CONFLICT。

removeMember（仅管理员）：目标是成员的 accountId 时资格变为 removed，撤销提交后开始的授权不得再使用旧资格（INV-008 线性化）；账号与个人关注项保留，手机号可被再次添加。目标是待注册项的 id 时撤销它，该手机号此后不能再以注册进入。家庭唯一的管理员不能移除自己（409 STATE_CONFLICT）。成功返回移除后的成员列表。

resetMemberPassword（仅管理员）：为目标成员设置新密码，撤销其全部会话并置 mustChangePassword=true。管理员对自己调用为 422 VALIDATION_FAILED（本人改密用 changePassword）。listMembers 只返回当前有效成员（按当前这段资格的开始时间 joinedAt 升序）与待注册项（按创建时间升序），不含已移除成员；成员的手机号对管理员完整显示。

## 失败语义与授权顺序

- 授权顺序：401（令牌无效）→ 403 PASSWORD_CHANGE_REQUIRED → 400（JSON 语法）→ 404（路径家庭或目标不可见：非成员、已移除成员、别的家庭的 ID）→ 403 FORBIDDEN（成员但不是管理员）→ 422（字段）→ 409（幂等或状态）→ 2xx。鉴权先于幂等重放与对象相关字段校验，错误响应与成功响应一样 no-store 并带 X-Request-Id。契约据此声明：除 getCurrentAccount、changePassword、logout（须改密期间可用）外，每个已认证操作都声明 403（PASSWORD_CHANGE_REQUIRED；成员管理操作另有 FORBIDDEN），检查器核对这一清单。
- login：判定顺序 422（字段）→ 429（限流）→ 401。手机号不存在与密码错误同为 401 UNAUTHENTICATED，响应体（除 requestId）与耗时不可区分：手机号不存在时也做一次等量的 scrypt 计算（AC-721）。
- 限流（DEC-034）：login 的每次 401、registerAccount 的每次 403 记一次失败（422 不计数）；同一手机号 10 分钟内第 5 次失败之后、或同一来源 IP 10 分钟内第 30 次失败之后，login 与 registerAccount 返回 429 RATE_LIMITED 并带 Retry-After（距窗口结束的秒数），即使下一次密码正确也不签发、不写入。窗口自该手机号 / IP 的首次失败起固定 10 分钟，之后清零。手机号按归一化后的值计数，「138 0000 0000」的各种写法共用一个计数。计数是单实例内存，进程重启清零。
- registerAccount 不要求 Idempotency-Key（x-idempotency.exempt）：手机号是天然唯一键，重复提交得到 403，客户端转而登录（见下一节）。没有幂等键，就没有凭旧请求换发令牌的重放路径；令牌从不进入幂等缓存（INV-015）。
- 其余操作沿用既有口径：400 / 401 / 404 / 409 / 422 / 503。

## Android：直接进入（DEC-028、DEC-036、DEC-037）

页面只有这些：登录页（手机号、密码、「登录」、「没有账号？注册」）；注册页（手机号、密码两遍、称呼）；一次性的创建家庭页（仅 `canCreateFamily=true` 时出现）；家庭档案页（现有）；成员管理（仅管理员）；我的账号（称呼、手机号、修改密码、退出登录）；强制改密页；「未加入家庭」页（提示联系管理员，只有退出登录）。「连接家庭病历服务」页与家庭 ID 输入移除，安装包里没有任何修改服务地址的入口。

启动（DEC-037）：本地没有保存的会话 → 登录页。有 → 显示加载态并调用 getCurrentAccount：200 且 membership 有效 → 直接进家庭档案页（不闪登录页）；200 且 membership 为空 → 未加入家庭页（`canCreateFamily=true` 则先进创建家庭页）；200 且 mustChangePassword=true → 强制改密页；401 → 清除本地会话、登录页并提示「登录已失效，请重新登录」；网络不通 → 加载态上给出重试与退出登录。

运行中：除登录、注册以外的任一请求 401 → 清除本地会话、回到登录页并提示「登录已失效，请重新登录」，不自动重试、不再显示家庭数据。家庭级请求 404 时调用 getCurrentAccount：membership 为空 → 未加入家庭页。会话令牌用 Android Keystore 的密钥（AES-256-GCM）加密后存应用私有存储，不进备份、不进日志。

注册流程：注册成功后按 canCreateFamily 决定进创建家庭页还是家庭档案页（待注册名单里的手机号直接进家庭）。注册被拒（403 REGISTRATION_CLOSED）时，App 先用刚填的手机号与密码尝试登录一次：成功则按注册成功继续（上一次提交其实已经成功，只是响应丢了）；401 则留在注册页提示「这个手机号还不能注册：需要管理员先添加；已经注册过的请直接登录」。强制改密页没有跳过入口。成员管理里移除要先确认；重置密码要输入两遍新密码，成功后提示「请把新密码告诉成员，其登录后需先修改密码」。

构建（DEC-036）：服务地址是构建参数 `FH_BASE_URL`（Gradle 属性），写入 BuildConfig；未提供、不是绝对 http(s) URL、或非回环主机却不是 https，都在配置期失败，不产生安装包。自动化运行器显式传 `http://127.0.0.1:<端口>`（adb reverse），其余构建必须是 https。

## 任务

- TASK-013 服务端：账号、会话、限流、成员管理、createFamily 前提、迁移（只增表与可空列）、运维重置密码脚本（`services/api/scripts/`）、harness 改造。门槛 contract + integration + independent_review。
- TASK-014 Android：登录/注册/建家、启动核实、Keystore 会话、401 统一处理、强制改密、成员管理、我的账号、构建参数。门槛 integration + independent_review。
- TASK-015 Android 模拟器验收（AC-406）：用户在其 VPS 的 Android 10 模拟器上以 normal 模式触发（DEC-011/022/023/024/025）。门槛 device + independent_review。

## 测试口径

- 服务端集成测试里的既有夹具账号没有手机号和密码，不能登录；它们及其会话仍由夹具直接写数据库。「同时属于 A、B 两个家庭」的账号只存在于夹具（DEC-030 下接口不可达），仅用于验证逐项授权。走真实登录的用例从全新数据库开始，按 AC 的给定自己注册、建家、添加成员。AC-720 的并发建家用两个夹具会话：首个账号只有一个，接口造不出第二个无资格账号。
- 限流窗口用注入的时钟推进，不等待真实时间；登录失败计数在测试进程内，负向用例的失败次数要控制在同一 IP 的阈值之内，或在用例之间重置进程内计数。
- Android 集成（Robolectric + 真实 services/api）：登录、注册、会话失效、强制改密、成员管理各一条，从全新安装状态起走真实 UI；既有 API 级用例继续用夹具签发的令牌。
- CHG-011 使全部 12 个已完成任务的证据与 SLC-001/002/006 的就绪记录过期（规约摘要变化）；实现完成后按原口径重取，不降低既有用例的期望。设备用例（Slice001/002/006）改为经登录页进入。

## 部署前提（不是验收项）

手机经公网访问服务器必须走 https（域名与证书，或云厂商的负载均衡证书）；服务经反向代理时设置 `FH_TRUST_PROXY=1` 以取真实来源 IP。数据库需有备份：密码哈希与会话摘要随库走，没有别的副本。管理员忘记密码时在服务器上运行重置脚本（TASK-013 交付），App 不提供自助找回。服务第一次启动后，管理员应立即注册并建家：在此之前，任何能访问服务的人都可以注册成为首个账号；若被他人抢注，首版没有接管接口，只能停服务后清空数据库重来（此时还没有需要保留的病历）。
