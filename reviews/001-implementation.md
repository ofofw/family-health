# TASK-001 实现独立审查（SLC-001 家庭/患者 API）

- 审查记录 ID：EV-TASK-001-REVIEW-1；任务：TASK-001（SLC-001）
- 审查者：claude-sonnet-5-5 via T3 delegate，独立于实现代理
- 日期：2026-12-01；绑定快照：SPEC_SHA256=82fffdbb…，TASK_DEFINITIONS_SHA256=1f825e0a…，代码摘要 code_digest=0a44ec9d…（与 evidence/task-001-contract.json、evidence/task-001-integration.json 逐字一致）
- 结论先行：**ready**（0 条 blocking；6 条 open：medium×1、low×5）

## 一、审查范围与方法

审查对象：`specs/contracts/openapi.json`（唯一契约）、`specs/acceptance.json`（AC-001~014）、`specs/slices/001-family-access.md`、`specs/domain.md`、`specs/requirements.json`（INV-001/INV-008；仓库无独立 invariants.json）、`specs/tasks.json` 的 TASK-001；实现 `services/api/src/`（app、routes、contract、cursor、auth、errors、fingerprint、index、cli/migrate、db/pool|migrations|repository|tx）与 `scripts/gen-contract.mjs`、`package.json`、`README.md`；测试 `tests/integration/{harness,contract.test,slc001.test}.mjs`；证据 `evidence/task-001-{contract,integration}.{json,log}`。

方法：完整通读实现与测试源码；两轮全量 `npm test`（build + 契约测试 + 集成测试，embedded-postgres 真实 PG）；运行规约门禁并复算 spec/code digest 与证据比对；核对契约生成物 `sourceSha256` 与当前 `openapi.json` 哈希；另做 4 项独立探针（过期游标、游标页大小绑定、幂等键占用超 lock_timeout、生产入口缺环境启动拒绝）验证测试未覆盖路径的真实行为；grep 确认生产源码无测试夹具、无 `embedded-postgres` 引用、不读 `X-Account-Id` 等自报头。全部命令与原始输出见 [evidence/task-001-review.log](../evidence/task-001-review.log)。

范围核对（TASK-001 allowed_paths = `services/api/`、`tests/integration/`）：实现产物全部落在允许路径内；门禁 PASS 说明 specs/ 与 tasks.json 未漂移。项目无 git 历史，无法逐文件核对改动集，此点记为"未验证"（以文件清单 + 规约 SHA 为准）。语义漂移方面仅发现一处轻微契约外语义（X-Request-Id，IR1-04）。

## 二、运行结果

| 检查 | 结果 |
|---|---|
| `npm test` 第 1 轮 | build ✔ + 契约测试 4/4 + 集成测试 14/14（AC-001~014 全 ✔），exit 0 |
| `npm test` 第 2 轮 | 同上 18/18，exit 0，稳定 |
| `python3 tools/check_specs.py` | PASS；两个 SHA 与任务书给定值一致 |
| digest 复算 vs 证据 JSON | spec_digest、code_digest 均逐字相同；log 通过数/exit_code 与 JSON 声明一致 |
| 契约生成物新鲜度 | `sha256(openapi.json) = daaf868e… = contract.generated.json.sourceSha256`；契约测试每轮重新生成并逐字节比对 |
| 独立探针 | 过期游标 → 422 cursor invalid；游标绑定页大小不一致 → 422；幂等键被占用超 3s → 409 IDEMPOTENCY_IN_PROGRESS + Retry-After: 1、无对象泄露，释放后同键重试 fresh 201 |
| 生产入口 | 缺 DATABASE_URL / 缺 AUTH_ADAPTER_MODULE / 缺 CURSOR_SECRET 三种情形均拒绝启动 exit 2；测试夹具适配器只在 tests/integration/harness.mjs，生产源码不引用 |

每个 HTTP 响应都经 harness 的契约校验（状态码必须在契约内、body 过 `validateResponse` schema、`Cache-Control: no-store`、条件必备头、错误响应 `requestId === X-Request-Id`）；契约测试用"破坏示例必须被拒"反向证明响应校验器真的在工作。

## 三、用例-验收对照表

| AC | slc001.test.mjs 用例 | 充分性 | 备注 |
|---|---|---|---|
| AC-001 | AC-001 用例 | 充分 | 除响应断言外直接查库：memberships 恰一条 admin/active、families/memberships/idem 计数同增 |
| AC-002 | AC-002 用例 | 充分 | 9 种坏凭证 × 4 操作 = 36 组合全 401；带 `x-account-id` 自报头验证不被采信；响应仅 code/message/requestId、无对象 ID 泄露、计数不变 |
| AC-003 | AC-003 用例 | 充分 | 仅 displayName 建/读 roundtrip deepEqual；响应无 birthDate/accountId/phone/owner 键；同名两次创建为两个独立档案（计数=2） |
| AC-004 | AC-004 用例 | 基本充分 | 首屏 items.familyId 隔离、pageSize 四种非法值理由逐一断言、空家庭 items=[]+null 游标均验证；**未逐页翻完 A 家庭列表**（跨页由 AC-014 全量走页间接覆盖）→ IR1-05 |
| AC-005 | AC-005 用例 | 充分 | 8 种越权/混搭/非 UUID 组合统一 404，且断言除 requestId 外响应逐字段一致、不含 B 家庭任何数据、计数不变 |
| AC-006 | AC-006 用例 | 充分 | 撤销后 createFamily/createPatient 同键重放均 404、无 Idempotency-Replayed 头、不回显原对象 ID；再读写与新写入均 404；计数不变 |
| AC-007 | AC-007 用例 | 充分 | 同键同载荷重放 201+replayed=true+响应一致；**键序不同的原始 JSON 重放亦命中**（证明指纹键序无关）；createFamily 重放后计数不变。患者分支的计数不变为间接（同 ID deepEqual）→ IR1-05 |
| AC-008 | AC-008 用例 | 充分 | 409 IDEMPOTENCY_CONFLICT、无 Retry-After、无 replayed 头、原对象不变；同键配非法载荷先 422（校验先于占键）；createFamily 同理且计数不变 |
| AC-009 | AC-009 用例 | 充分（缺过期项） | B 游标用于 A → 授权后 422 且无 B 内容/无 items 键；篡改载荷/签名/非规范 base64url/空签名/无点分/垃圾/超长/空串全 422；无权限账号先 404；同家庭他账号复用游标 422；页大小不符 422；cursor+pageSize 双错聚合一响应。**缺 TTL 过期用例** → IR1-02 |
| AC-010 | AC-010 用例 | 充分 | 7 个越权字段全 unknown_field；全空白称呼 422；10 种非法 birthDate（2026-02-30、13 月、0 月、带时间后缀、未来、''、null、数字、非补零）全 invalid；缺 required；幂等键缺失+未知字段聚合 422；键 16/128 边界与 pattern；5 种语法错 JSON→400 且不回显注入 secret；合法 JSON 非对象（字符串/数组/null/数字）→422 body invalid；无凭证+坏 JSON 先 401；计数不变 |
| AC-011 | AC-011 用例 | 充分（含空转断言） | 10 路并发恰一次 fresh、重放同一 ID、库中恰 1 行；createFamily 6 路并发 1 个家庭 1 条 admin。但 IN_PROGRESS 分支实际不触发，其 Retry-After 断言空转 → IR1-01（审查者探针已证实现正确） |
| AC-012 | AC-012 用例 | 充分 | PG 触发器注入 memberships 写入失败 → 503 且不泄露 INJECTED/表名/SQLSTATE；家庭/幂等键/资格全回滚、无孤儿家庭；恢复后同键 fresh 201 仅一份，再重放 replayed=true |
| AC-013 | AC-013 用例 | 充分 | 两账号同键同载荷各自独立家庭+admin；A 重放只回 A 自己结果；createPatient 同账号同键跨家庭两对象（作用域含 familyId） |
| AC-014 | AC-014 用例 | 充分 | 受控 created_at 种子含同刻 tie；3 页 [3,3,1] 不重不漏恰为种子集合；严格 (createdAt,id) 升序、tie 按 id；快照后新增项不入旧游标链；新一轮首屏含新增且末位、nextCursor=null |

总体：14 条用例与 AC 一一对应，断言普遍"状态码 + 语义字段 + 库内事实 + 计数不变"四层交叉，且多处以注入 secret 验证不回显，质量高于常见水平。未发现同义反复或"只验证形状"的用例；两处空转/间接断言已记入发现。

## 四、发现清单（与 evidence/task-001-review.json 一致）

| ID | 严重度 | 阻断 | 标题 | 位置 |
|---|---|---|---|---|
| IR1-01 | medium | 否 | IDEMPOTENCY_IN_PROGRESS（409 + Retry-After）分支无已提交测试覆盖，AC-011 中相关断言组实际空转 | tests/integration/slc001.test.mjs:317-349；services/api/src/db/repository.ts:131,140；src/errors.ts:50-52 |
| IR1-02 | low | 否 | 游标 TTL 过期路径无测试覆盖（实现经探针验证正确） | services/api/src/http/routes.ts:126；slc001.test.mjs:217-259 |
| IR1-03 | low | 否 | contract.ts 参数校验器缓存键不含 operationId，潜伏同名参数冲突风险（当前不可触发） | services/api/src/contract.ts:74-81,94-103 |
| IR1-04 | low | 否 | X-Request-Id 响应头为契约未声明的实现附加语义（轻微规约漂移，无害） | services/api/src/http/app.ts:46 |
| IR1-05 | low | 否 | AC-004 未逐页走完列表；AC-007 患者重放分支未直接断言计数不变 | tests/integration/slc001.test.mjs:83-107,163-190 |
| IR1-06 | low | 否 | services/api devDependencies 的 embedded-postgres 冗余声明（实际依赖在 tests/integration） | services/api/package.json:28 |

细节与复现/推理见 [evidence/task-001-review.json](../evidence/task-001-review.json) 与运行日志。补充说明两点判定尺度：IR1-01 不判阻断，因为 AC-011 契约明确允许"处理中 409 **或**成功重放 201"，且审查者已用独立探针证明该分支实现正确，缺口在证据链而非行为；IR1-04 属"实现引入契约外语义"的最轻微形态（可运维有益、与既有契约不冲突），按约定不把"可以更好"升级为阻断。

## 五、结论

**verdict: ready**（可进入 independent_review 归档并支持 TASK-001 标记 done；6 条 open 发现均不阻断，建议按 IR1-01 → IR1-02 → IR1-05 顺序补测试，IR1-03/04/06 随后续切片顺手处理）。

核心判断：授权顺序（401 → 400 → 404 → 422 → 409/201）在代码与测试两层均成立；幂等的占键-写入-响应同事务、撤销优先于重放、指纹键序无关、跨账号/跨家庭键隔离全部有真实执行证据；游标 HMAC 绑定与 keyset 稳定排序经源码走查、全量走页用例与独立探针三重确认；错误面（503 不泄细节、400 不回显、no-store、requestId 一致）由 harness 对每个响应强制校验；生产入口约束经实跑验证。未验证事项：无 git 历史下的精确改动集、真实登录供应商（DEC-005 未决）、真机与后续切片行为——均不在本切片声明范围内。
