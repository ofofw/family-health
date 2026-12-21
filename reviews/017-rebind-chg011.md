# CHG-011 收口重绑说明（SLC-001 / SLC-002 / SLC-006 就绪记录换绑；主代理登记）

- 重绑前绑定值：规约摘要 `650cdfa116b236fa88104dfa1f1655bde58718f44e452ca4bc8086fbbbea8aed`、任务定义摘要 `21d9cda9bd14228c21f215298ca446ca32b2adbe3c9e7143144c6205a59db0e8`（即 2d2f4b9 时的快照，SLC-006 收口批所绑；本次在 `git archive 2d2f4b9` 导出树上实算确认）
- 重绑后绑定值：规约摘要 `629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52`（SLC-007 翻 ready 后）、任务定义摘要 `5052f5038eb6c49f26ac285115d320664971e3987a0db96b5100c50662009f44`
- 重绑触发因子：CHG-011（账号登录与直接进入）——新增 SLC-007（9 个操作 + 共有的 createFamily 增量）与 TASK-013~015、AC-701~725 与 AC-406、DEC-028~038，契约 0.3.0 → 0.4.0；其后自审修订 SA-01~13、第三轮审查后的修订 RR-01~06、翻 ready 两处状态翻转
- 独立结论来源：`reviews/015-slc007-readiness.md` 第八节（SLC-001 增量过审）、第九节（SLC-002 / SLC-006 rebind_ready，a0d3aa4 ↔ 8dafa26 逐键比较）；`reviews/016-slc007-readiness-delta.md` 第六节（8dafa26 ↔ 1f4f170 逐键比较，三切片 rebind_ready 延续）。两份报告均给出 `rebind: SLC-001 rebind_ready；SLC-002 rebind_ready；SLC-006 rebind_ready`，verdict ready、阻断 0
- 本文件是主代理的登记记录，不是独立审查；独立审查员只读过提交 8dafa26 与 1f4f170，没有见过本文件（`reviews/` 不入规约摘要）

## 一、机械核对（主代理，翻 ready 之前在 1f4f170 上重做）

机械核对（2d2f4b9 ↔ 1f4f170，openapi.json 按 operationId / schema 名逐对象 deep-compare，acceptance.json / slices.json / tasks.json / requirements.json 逐条比较）：26 个既有操作无一删除，其中 25 个的变化恰为新增 responses.403（同一 Forbidden 引用），只有 createFamily 另有 description、responses.409.$ref（IdempotencyConflict → WriteConflict）、x-invariants 三处变化；既有 53 个 Schema 中仅 Error.code 枚举 +4（FORBIDDEN、REGISTRATION_CLOSED、PASSWORD_CHANGE_REQUIRED、RATE_LIMITED），Unauthenticated/StateConflict 只改描述；既有 16 条需求与 INV-001~012 逐条 deep-equal（新增 RQ-017、INV-013~016）；既有 66 条 AC 中只有 AC-001/005/013 改写（均属 SLC-001）；三切片的 slices.json 条目 deep-equal；TASK-001~012 定义字段零变化，新增 TASK-013~015。任务定义摘要的变化即新增三个任务及 TASK-013 的 cases/依赖决策。

规约快照的其余变化：`specs/decisions.json`（DEC-005 superseded、新增 DEC-028~038）、`specs/domain.md` / `product.md` / `workflow.md` 的 CHG-011 说明句、`specs/slices/001-family-access.md`（4 处）、`specs/slices/007-accounts-and-direct-entry.md`（新增）、`tools/check_specs.py` 与自测（SA-08/11/12、RR-05）。切片文件 002 与 006 相对 2d2f4b9 零改动（`git diff --stat 2d2f4b9..1f4f170 -- specs/slices/002-*.md specs/slices/006-*.md` 为空）。

## 二、逐切片结论

- **SLC-001**：createFamily 的变化（单家庭前提与两种 409、409 引用 IdempotencyConflict → WriteConflict、x-invariants +INV-013、须改密账号的 403）由第三轮审查员单独过审：幂等重放语义（重放重新验证会话与资格）保留且与单家庭前提不冲突（reviews/015 第八节）。AC-001 的前提从账号级「无既有家庭」收窄为服务器级、then 不变；AC-005 把「同时属于 A/B 的账号」写实为 DEC-030 下接口不可达、仅由夹具写入，then 不变；AC-013 改用 createPatient 行使「不同账号同键不串用」，核心断言保留。切片文件 4 处改动如实。其余三个操作只多一个 403 声明。**rebind_ready**。
- **SLC-002**：17 个操作与切片文件的全部行为条款、澄清句零变化，各操作只多一个 403 Forbidden 声明（须改密账号调用任何已认证操作的真实行为，SA-12 把契约对齐到服务端语义，不是行为变更）；Error.code 枚举只增（客户端兼容性在变更记录第 6 节说明）；Unauthenticated/StateConflict 的描述改写为会话口径，不改变状态码语义。AC-101~121 逐字段零变化。**rebind_ready**。
- **SLC-006**：6 个操作（含由 SLC-006 细化的 listDocuments）与切片文件零变化，各操作只多一个 403 声明；AC-601~620、AC-104、AC-106 逐字段零变化。**rebind_ready**。

## 三、翻 ready 的差异

翻 ready 只改两处：`specs/slices.json` 的 SLC-007 条目 `status: specified → ready` 并追加 `review` 指针（放在末尾，与 SLC-006 做法一致）；`specs/slices/007-accounts-and-direct-entry.md` 第 3 行状态句换成 SLC-002/006 同款句式。三、四轮审查员的干跑模拟（reviews/015 第十节、reviews/016 第一节）均预告翻后摘要 `629fbf17fd822a09c71c4eabf45a7ebbbdc3b27bc3c105c286dd14da5c0cdb52`，收口时实算一致。

## 四、门禁预期

重绑后 `python3 tools/check_specs.py` 应恰为 58 条「证据规约快照过期」（TASK-001~012 的全部证据绑在旧摘要上），无其他错误；待 TASK-013/014 落地与 TASK-015 之后统一重取证据。本批零代码改动，未重跑任何运行证据。

## 五、局限

- 独立审查员的重绑结论覆盖到 1f4f170（第四轮）；翻 ready 的两处状态翻转只经审查员的干跑模拟核对摘要预告值，真实登记文件（本文件、`reviews/007-slice-readiness.json`、三份记录的新条目）未经独立复核（`reviews/` 不入规约摘要，不影响门禁）。
- 本批没有运行证据可重跑；TASK-013 沙箱实现对 AC 的实际覆盖以其入库后的证据为准。
- 审查员无会话记录访问权限，用户引文只做文本互证（reviews/015、016 的 limitations 延续）。
