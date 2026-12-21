# CHG-011 / SLC-007 就绪独立审查·第四轮增量复审（reviews/016）

- 审查人：独立审查委派（claude-sonnet-5-5，与规约编写者相互独立）
- 审查时间：2026-12-21
- 性质：只读审查。除本文件与 `evidence/slc-readiness-review-chg011-delta.log` 外未改动任何文件；变异试验与翻 ready 干跑全部在 /tmp 一次性副本上进行，副本用后已删除。

verdict: ready
rebind: SLC-001 rebind_ready；SLC-002 rebind_ready；SLC-006 rebind_ready
blocking: 0
findings: 无

## 一、所审对象与实测摘要

- 所审 HEAD：`1f4f170`（main，工作区干净，`git status --short` 为空）。修订量为 `git diff 8dafa26..1f4f170 -- specs tools README.md changes`，恰两个提交：c752c7a（第三轮报告与留档入库）+ 1f4f170（修订）；触及 10 个文件、+173/−14 行，全部 hunks 已逐个读过。
- SPEC 摘要实测（`python3 tools/check_specs.py --digest`）：`d30fa24f78b6f729fc9a7d76d5147431cc58a1677bdc8aba8724aed8698692ce` —— 与变更记录 §9 末批次一致。
- TASK-DEFS 摘要实测（`--task-digest`）：`5052f5038eb6c49f26ac285115d320664971e3987a0db96b5100c50662009f44` —— 一致（TASK-013 的 cases +4、blocking_decisions +DEC-038 所致，符合该批次的申报）。
- `python3 tools/check_specs.py`：恰 64 条已知过期项（58 条「证据规约快照过期」+ SLC-001/002/006 各 2 条「ready审查缺失或过期」「任务定义已变化，就绪审查过期」），无其他任何错误 —— 与变更记录 §9 一致。
- 翻 ready 干跑（/tmp 一次性 git clone，`git diff` 核验恰两处改动、slices.json JSON 往返字节稳定预先验证）：翻后 `--digest` = `629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52`（与预告值一致），`--task-digest` 不变；门禁 65 条 = 上述 64 条 + 恰一条 `FAIL: SLC-007 ready审查不可读`（其余 64 条排序 diff 为空）。第三轮预告的 a5efbb19… 随本批作废，实测确认新值。
- 附加干跑：在副本里模拟登记 `reviews/007-slice-readiness.json`（verdict ready、scope=SLC-007 全部 10 操作 + 6 不变量、findings 含一条 open 非阻断项）后，门禁回到恰 64 条 —— ready 结构检查（含 findings 清单、scope 覆盖、open 非阻断发现放行）全部可过，且证明 RR-07「就绪记录留 open」的登记形态机械上成立。
- 变异 (i)(ii) 各恰新增一条预期错误（见第五节）；(iii) 恢复后门禁输出与真实仓库逐行 diff 为空。检查器自测 `-k oneof_example` 1 个用例通过（21.4 秒）。
- 命令与输出按时间顺序存档于 `evidence/slc-readiness-review-chg011-delta.log`；/tmp 副本用后已删除。

## 二、RR-01~07 逐项核对表

不采信变更记录的说法，逐项以当前 HEAD 文本与命令输出为证：

| 编号 | 对应 IR7R | 核对方法 | 结论 | 备注 |
| --- | --- | --- | --- | --- |
| RR-01 MemberList 示例单家庭归属 | IR7R-01 | 读 `specs/contracts/openapi.json` MemberList.examples[0]（:8915-8944）并与 listMembers 操作级示例（:4101-4131）、Member/MemberInvite 组件示例对照 | 成立 | 第 1 条已改为管理员妈妈（accountId `78c4b180-3d77-4287-b2c8-18c065736149`、phone `13800000000`、role admin、joinedAt `04:00:00Z`），第 2 条爸爸（`5f1f0f0e…`、role member、`04:10:00Z`），第 3 条待注册项（`13911112222`、status=pending）。每个 accountId 恰出现一次，INV-013 不再被违反；成员按 joinedAt 升序在前、待注册项在后，与描述的排序一致；与 015 建议的修法逐字段一致，与 listMembers 操作级示例完全相同 |
| RR-02 README 状态句 | IR7R-02 | 读 `README.md:34`、`specs/decisions.json` DEC-005/DEC-007、`specs/product.md:9` | 成立 | 该句已改为「DEC-007（有效期）仍 open……登录方式已由 DEC-029 定为手机号 + 密码（取代 DEC-005，待 CHG-011 实现）」，与 DEC-005 status=superseded（含取代说明）、DEC-007 status=open、product.md「有效期（DEC-007）仍未决」三处一致；无前后矛盾残留 |
| RR-03 登记 DEC-038 | IR7R-03 | 读 `specs/decisions.json`（:263-267）并核对全部引用点与先例（详见第四节） | 成立 | 字段恰为 id/status/authority/title/decision，engineering/adopted；切片、契约两处描述、TASK-013 blocking_decisions、变更记录四处引用齐全；引用位置与 DEC-026/027 先例同级，无遗漏处 |
| RR-04 新增 AC-722~725 | IR7R-04 | 读 `specs/acceptance.json`（:1883-1967）并逐条与契约、切片、tasks/slices 映射对照（详见第三节） | 成立 | IR7R-04 点名的五类有定义无用例的失败语义（addMember 三种 409、resetMemberPassword 对自己 422、login 字段 422、addMember 字段 422、logout 重复登出 401）全部有对应用例；「密码留空」的写法与 LoginCreate.minLength=1 的契约口径一致（7 字符密码确为 401 而非 422） |
| RR-05 检查器 oneOf 逐分支校验 | IR7R-05 | 读 `tools/check_specs.py:256-271` + 变异 (i)(ii)(iii) + 自测（详见第五节） | 成立 | 分支错误不外露、全部失败恰报一条、合法示例零误伤；自测 test_oneof_example_must_match_one_branch 通过 |
| RR-06 oneOf 判别说明 | IR7R-06 | 读 openapi.json addMember 201 schema description（:4234）与 MemberList.items description（:8900） | 成立 | 两处均补了以有无 accountId（及 status=active/pending）区分的 description，且写明「客户端按字段判断，不依赖 oneOf 的分支顺序」。采用 description 而非正式 discriminator 字段，正是 015 建议的最小修法；本案两端客户端均为手写，无代码生成影响 |
| RR-07 会话数上限留 open | IR7R-07 | 读 changes §8 RR-07；核对 reviews/006-slice-readiness.json 的 findings 结构先例与检查器对 ready 记录的放行规则（`check_specs.py:393-394`：open 且非阻断不报错）；附加干跑 5.6 实证 | 成立（处置可接受） | 「首版不处理、就绪记录留 open（非阻断）」与 IR7R-07 自己的建议（「首版可不处理」）一致；一家人规模 + 单实例 + 令牌只存摘要下风险可接受；如需收紧属可逆工程选择（届时改 DEC-034 与契约并重新取证）。不触发 AGENTS.md 第 2 条的任何升级条件。实际登记发生在翻 ready 时，本审查已验证该形态可通过检查器 |

## 三、AC-722~725 逐条核对

**AC-722（添加成员的状态冲突与数量上限，negative，INV-013）——成立。**
- 可证伪：given/when/then 完整，每步断言可观察（响应码、列表条数、资格与待注册项不变）。
- 契约一致：三种 409 与 addMember 描述逐一对应——已是本家庭有效成员（openapi.json:4159）、已在待注册名单（同句）、合计满 200（DEC-038 句）；409 响应引用 WriteConflict，其组件描述覆盖 STATE_CONFLICT。「移除一个待注册项后再添加 D 得 201（待注册项）」与 removeMember 描述（撤销待注册项后该手机号不能再以注册进入；D 未注册也不在名单，重新添加得到新待注册项）一致。
- 可达性核算：given 状态合计 3 条（管理员 A + 成员 B + 待注册 C），补到 200 需 **197 次 addMember**——每次给未注册的归一化合法手机号（pattern `^1\d{10}$` 有充足号码空间）、各带不同 Idempotency-Key；addMember 不在限流范围（DEC-034/切片 L37 只对 login/registerAccount 失败计数），契约对次数无其他限制 → 197 次逐个 201 可达 200 上限，随后添加 D 409、列表仍 200、移除一个待注册项后添加 D 201，全部在契约下可行使。
- 映射：requirements RQ-002/RQ-017、invariants INV-013（「不新增资格」行使一个账号最多一份有效资格）、operations [addMember, listMembers, removeMember] 均存在；归 SLC-007 与 TASK-013，不在 TASK-014/015。

**AC-723（成员管理的字段校验，negative，INV-014+INV-015）——成立。**
- 契约一致：对自己重置密码 422 与 resetMemberPassword 描述逐字一致（openapi.json:4399「管理员对自己调用按 422 VALIDATION_FAILED（本人修改密码用 changePassword）」）；「41 个字符的手机号」落在 MemberAdd.phone 的 maxLength=40 之外（:8954），「12345」「abc」归一化后不匹配 `^1\d{10}$`（MemberAdd.phone 描述写明「归一化后不匹配…为 422」，DEC-035 同口径）→ 三种均 422；violations 指向 phone 的写法与契约既有口径一致（Violation.field =「仅公开请求字段路径，不包含值」；PasswordChange.currentPassword 已有「violations 指向 currentPassword」的同款写法）。
- 可证伪：422 之外的四项断言全部可观察——旧密码仍可登录（login 在 operations）、当前令牌仍可用与 mustChangePassword 仍为 false（getCurrentAccount 在 operations）、「不产生待注册项」（与 AC-712「账号数始终为 1」同为数据库级断言的既有口径，不必须 listMembers）；「响应都不回显密码」是 INV-015 的直接行使。
- 限流核算：resetMemberPassword 与 addMember 都不限流；唯一一次 login 是成功登录（成功不计数）→ 无 429 干扰。
- 备注（非发现）：given 提到的「成员 M 在册」在 when/then 中未被直接引用，属背景性夹具描述，不影响可证伪性。
- 映射：requirements RQ-002/RQ-017；operations 四个均存在；归 SLC-007 与 TASK-013。

**AC-724（登录的字段校验，negative，INV-015）——成立，「密码留空」写法正确。**
- 契约口径：LoginCreate.password 只有 minLength=1 / maxLength=128（openapi.json:8710-8715）→ **「密码留空」（空串）违反 minLength=1，是 422；「7 个字符的密码」在约束之内，会走到 401**。AC 写「密码留空」而没写「7 个字符」正是按契约的正确写法（AC-711 的 7 字符用例在注册侧，注册密码 minLength=8，两处口径互不混淆）。
- 「422 不计入限流」的依据：DEC-034 第 (5) 条（「同一手机号 10 分钟内 5 次、同一来源 IP 10 分钟内 30 次失败后返回 429」）与切片 L37 明文「login 的每次 401、registerAccount 的每次 403 记一次失败（**422 不计数**）」、login 契约描述的判定顺序 422 → 429 → 401，三处一致。
- 限流次数核算：6 次 422（「12345」「abc」、密码留空各两次）计 0 次；错误密码 1 次计 1 次，1 < 5（手机号）且 1 < 30（IP）→ 401 而非 429 的期望成立。「账号的会话数不变」可观察（422/401 都不发令牌，数据库级断言与 AC-712 同口径）。
- 映射：operations [login]；requirements RQ-017、invariants INV-015（不回显密码）；归 SLC-007 与 TASK-013。

**AC-725（重复登出，negative，INV-016）——成立。**
- 契约一致：logout 描述（openapi.json:3750）「撤销发出本请求的会话令牌；同一账号在其他设备上的会话不受影响。令牌已失效时为 401。幂等：对同一令牌重复登出得到同样的 401，不会撤销别的会话」——AC 的三个断言（第一次 200、第二次 401、T1 401/T2 200）与其逐句对应。
- 与 INV-016 一致（「登出使当前会话失效」——只当前）；与 AC-705 不重复也不冲突：AC-705 行使「登出后 T1 立即 401、T2 仍可用 + 改密撤销全部会话」，AC-725 行使的是 015 点名的缺口「**重复**登出同一令牌得到同样 401」及其不波及 T2，两者互补（T1/T2 的 200/401 断言重叠是同一事实的两个观测点，期望相同无矛盾）。
- 映射：operations [logout, getCurrentAccount]；requirements RQ-017、invariants INV-016（与 logout 的 x-invariants 一致）；归 SLC-007 与 TASK-013。

**汇总**：四条 AC 的 given/when/then 均完整、可证伪、与契约无矛盾；kind 均为 negative（失败语义行使，恰当）；requirements/invariants/operations 引用全部存在；每条恰由 TASK-013 承接（SLC-007 cases 同步 +4，TASK-014/015 不含）；全部只有 positive 补充而无删减，SLC-007 六个不变量的 positive+negative 覆盖仍成立（干跑 5.6 中 ready 不变量检查实际通过）。

## 四、DEC-038 与引用一致性

- **字段**：恰为 id/status/authority/title/decision 五键（specs/decisions.json:263-267），status=adopted、authority=engineering —— 结构合法，归类正确（数量上限是 DEC-031~033 之内的可逆工程选择，与 DEC-027 的登记先例同类）。
- **内容与契约一致**：「合计不超过 200」↔ MemberList.items maxItems=200 + addMember/MemberList 描述；「达到上限后 addMember 返回 409 STATE_CONFLICT」↔ addMember 409 引用 WriteConflict（组件描述含 STATE_CONFLICT）；「直到有成员被移除或待注册项被撤销」↔ removeMember 两种目标的语义；「listMembers 一次返回全部、不翻页」↔ listMembers 仅 FamilyId 一个路径参数、无任何分页参数。备注（非发现）：括注「与 DEC-027 第 (6) 条同口径」指的是「不翻页」这一政策先例——DEC-027(6) 另有 1000 条截断细节而 DEC-038 无截断（上游 200 上限已使列表有界，「一次返回全部」自洽），两决策各写明了各自的完整规则，不构成矛盾。
- **引用一致**：切片 L3（「工程选择见 DEC-034~038」）与 L27（addMember 段内「（DEC-038）」）、契约 addMember 描述（:4159）与 MemberList 描述（:8894）、TASK-013 的 blocking_decisions（specs/tasks.json:543）、变更记录 §8 RR-03 与 §9——共四处引用 + 定义本身，内容互相一致。
- **有无漏引**：按本项目先例核对——DEC-027（同类工程决策包）也只在所属切片、契约描述与 tasks 出现，不进 domain.md/product.md/workflow.md；DEC-026 进 domain.md 是因为 domain.md 描述 IndicatorFollow 的实体语义，而成员数量上限不是领域规则或实体语义（domain.md 的成员管理段只写控制权归属，无数量规则；product.md/workflow.md 无成员数量内容）。结论：无该引用而漏引之处。
- TASK-013 status=planned 不受 blocking_decisions 增项影响；DEC-038 已 adopted，未来转 in_progress/done 时的「依赖未决决策」检查不受阻。

## 五、检查器 oneOf 改动：代码阅读 + 变异 + 自测

**代码阅读结论（tools/check_specs.py:256-271）**：
1. **分支错误不外露**：每个分支试算前记录 `before = len(errors)`，试算后把 `errors[before:]` 暂存进 branches 并 `del errors[before:]` 还原——分支错误不进入总错误清单。
2. **全部失败恰报一条**：`all(branches)` 为真（每个分支都至少有一条错误）时只 append 一条合并错误，每分支取首条错误拼进消息（变异 (i)(ii) 实测各恰一条 FAIL；65 行 = 64 已知 + 1 新增）。
3. **任一分支通过即通过**：存在空分支清单时 `all(branches)` 为假、不报错（SessionInfo 示例 membership=null 时 null 分支通过、Membership 分支的「类型不符」被暂存吞掉，合法示例零误伤由变异 (iii) 全量证实）。
4. **分支之外的关键字继续按原逻辑**：`set(schema) <= {'oneOf','description'}` 才提前 return；否则落到原有 type/enum/properties/items/字符串校验——即 oneOf 与别的关键字并存时两套校验都执行（当前契约的 6 个 oneOf 示例位点都只有 oneOf+description，此路径是防御性的，代码路径存在且正确）。
5. **递归嵌套 oneOf 正常**：membership/family 的 `oneOf: [{$ref}, {type: null}]` 经 deref 递归进入分支 sample；内层同样先暂存后还原，外层分支看到的至多是内层合并后的那一条，不会双层叠加，也不会因 $ref 自引用死递归（Member/MemberInvite 内无 oneOf）。
6. 细节（非发现）：合并错误每分支只取 msgs[0]，分支内后续错误不进消息——失败已被报告，细节截断符合 RR-05「合并成一条」的设计；`oneOf: []` 的病态 schema 会得到一条分支列表为空的消息（响亮失败方向，契约中不存在）。
7. 附带收益：该规则对契约全部 oneOf 位点生效（不止 IR7R-05 点名的 4 处，还包括 PartialDate 等 string|null 位点），变异 (iii) 证明这些位点的全部合法示例无一误伤。

**变异结果（/tmp 副本，用副本自身 tools/check_specs.py）**：
- (i) addMember 201 的 member 示例删 accountId → 恰新增一条 `FAIL: member 示例不符合 oneOf 的任何分支：分支1 member 示例缺必需字段；分支2 member 示例缺必需字段` ✓（where 取 examples 字典键名，与代码走读一致）
- (ii) MemberList 示例第 3 项 status 改 active → 恰新增一条 `FAIL: MemberList.items[] 示例不符合 oneOf 的任何分支：分支1 MemberList.items[] 示例缺必需字段；分支2 MemberList.items[].status 示例枚举不符` ✓（分支级细节进合并消息，数组兄弟项不产生噪音）
- (iii) 恢复后门禁恰 64 条已知项，输出与真实仓库逐行 diff 为空 → **新规则对全部合法示例零误伤** ✓
- 自测：`python3 -m unittest discover -s tools/tests -p "test*.py" -k oneof_example` → test_oneof_example_must_match_one_branch 通过（21.4 秒，exit 0）。用例自身还钉住了「status 改 active」「phone 改 139 后再复原」与「合法成员条目替换」的放行路径。

## 六、SLC-001/002/006 重绑是否延续

机械核对（8dafa26 与 1f4f170 两版 JSON 逐键比较，见留档 5.7）：

- 三切片的 **26 个契约操作**（按 x-slice 过滤，操作对象含全部键：description/responses/parameters/security/x-requirements/x-invariants 等）deep-equal = True；
- 三切片的 **55 条验收用例** deep-equal = True；
- slices.json 的**三条切片条目** deep-equal = True；
- components.schemas 键集合无增删；本批改动的 MemberList/addMember 201 的 `$ref` 只出现在 paths 的 2 处（listMembers/removeMember 的 200 响应，均 x-slice SLC-007）——被改组件不进入任何 SLC-001/002/006 操作的响应形状；
- 三切片条目的 blocking_decisions 未因 DEC-038 变化（条目 deep-equal 已含此键）。

结论：修订量全部落在 SLC-007 自有文本（addMember、MemberList、AC-722~725、SLC-007/TASK-013 条目）、检查器与人读文件（README、changes）内，未触碰 SLC-001/002/006 自己的契约操作、范围文字或 AC。**SLC-001 rebind_ready；SLC-002 rebind_ready；SLC-006 rebind_ready——第三轮结论延续**。三切片就绪记录仍处「已过期待重绑」状态（门禁各 2 条，与第三轮时相同），重绑本身在翻 ready 后按原口径办理，不因本轮改变。

## 七、发现清单（IR7R4-xx）

| 编号 | scope | severity | 阻断 | file:line | 问题与证据 | 建议修法 |
| --- | --- | --- | --- | --- | --- | --- |

本轮**无发现**（findings: 无）。逐项核对与三项变异、自测、干跑均未出现：使实现者写出错误行为、用例不可证伪、用例互相矛盾三类阻断中的任何一种；也未出现值得登记的非阻断缺陷。核对中注意过、评估后不构成发现的点（留痕备查）：AC-723 given 的「成员 M 在册」未被 when/then 直接使用（背景性夹具描述，不影响可证伪性，AC-712 已有数据库级断言先例）；DEC-038 括注「与 DEC-027 第 (6) 条同口径」指「不翻页」政策而非截断细节（两决策各自写明完整规则，无矛盾）；RR-06 用 description 而非正式 discriminator（015 已评估本案手写客户端无影响，属其建议的最小修法）。

## 八、limitations

- 本轮按任务口径只审「第三轮之后的修订量」（8dafa26..1f4f170）；第三轮全量审查的结论（015 的 2.1 节九点、契约逐操作核对、SA-01~13 核对等）延续采信、未重做。对修订量涉及的每个 RR 均重新独立对照了文件与命令，未沿用表内说法。
- 检查器自测只跑了任务点名的 `-k oneof_example` 子集（1 个用例，21.4 秒）；全量自测未跑（其中 test_baseline 与 test_task_status_evidence_note_change_keeps_digest_and_review 在证据重取前必然失败，与既往各轮口径一致）。
- 翻 ready 后的 65 条门禁只证明「缺审查记录」这一个缺口；真正的 `reviews/007-slice-readiness.json` 尚不存在，其 findings/scope 检查路径是用**模拟记录**在副本里走通的（留档 5.6）。真实登记时须以本报告的 verdict、实测摘要值与 scope（SLC-007 全部 10 操作 + 6 不变量）撰写，并把 IR7R-07 登记为 open 非阻断项——登记动作属翻 ready 批次，不在本只读审查范围内。
- 用户原话与 §2 引文的互证第三轮已做、本轮修订量未触碰 §2，未重做；若引文与原始会话有出入，本审查无法发现（015 limitation 延续）。
- 变异只做了任务指定的 (i)(ii)(iii) 与记录模板干跑，未扩展成全量变异矩阵；检查器可能存在清单之外的其它理论逃逸形状（015 limitation 延续，本批 oneOf 改动不新增已知逃逸）。
- TASK-013 的 /tmp 沙箱实现与集成测试不在仓库内，无法核对其对 AC-722~725 的实际覆盖（015 limitation 延续；变更记录 §9 末批次申报沙箱已按 4 条 AC 补写，落地时以 TASK-013 证据为准）。
- 服务端真实行为（限流、并发线性化、200 上限的并发竞态）属 TASK-013 实现与集成验证对象，规约审查不验证实现。

## 九、结论

CHG-011 第三轮审查后的修订量（RR-01~06 + RR-07 处置）经独立复核**全部成立**：MemberList 示例不再违反 INV-013 且与操作级示例一致；README 状态句与 decisions.json 一致；DEC-038 字段、内容、引用齐全且与契约/切片/TASK-013 一致、无漏引；AC-722~725 可证伪、与契约逐条一致（含「密码留空=422、7 字符=401」的口径与 422 不计限流的核算）、映射正确且恰由 TASK-013 承接；检查器 oneOf 逐分支校验按设计工作、三项变异全部按预期报错、合法示例零误伤、自测通过；翻 ready 干跑复现预告摘要 `629fbf17…` 与 65 条门禁，模拟登记后回到 64 条。

**用户升级判断（AGENTS.md 第 2 条）**：无需升级。DEC-038 是可逆工程选择（一家人规模的数量上限，不改变共同可见范围、无删除语义、无外部费用、不扩大首版范围，登记了调整方式）；AC-724 的「密码留空」是 LoginCreate.minLength=1 的契约既有口径而非新要求；RR-07 留 open 属可逆工程选择的暂缓处理且已写入处置方案。三项均不触发放大的升级条件。

阻断项：无。verdict: **ready** —— 修订量正确闭合 IR7R-01~06、RR-07 处置可接受、未引入新问题，第三轮 ready 结论延续；SLC-007 可按第 8 节既定流程翻 ready、登记 reviews/007-slice-readiness.json（携带 IR7R-07 open 非阻断）并重绑 SLC-001/002/006。
