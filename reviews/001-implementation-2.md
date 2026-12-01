# TASK-001 实现独立复审·第二轮（SLC-001 家庭/患者 API）

- 审查记录 ID：EV-TASK-001-REVIEW-2；任务：TASK-001（SLC-001）；前轮：[EV-TASK-001-REVIEW-1](../evidence/task-001-review.json)（ready，6 条 open 非阻断）
- 审查者：claude-sonnet-5-5 via T3 delegate，独立于实现代理
- 日期：2026-12-01；绑定快照：SPEC_SHA256=82fffdbb…（与前轮一致，规约未漂移），代码摘要 **code_digest=0b020d2d…**（修复后新值，与两层证据 JSON 逐字一致；前轮为 0a44ec9d…，差异即修复波次本身）
- 结论先行：**ready**（第一轮 6 条：5 条 resolved、1 条 open 延后；新发现 2 条 open 非阻断：low×2；0 条 blocking）

## 一、方法

只读复审，不修改任何既有文件，仅产出本报告与 `evidence/task-001-review-2.{log,json}`。针对实现者声明的 6 条处置逐条核实：

1. **实跑验证**：`npm test` 完整跑 2 轮（build + 契约测试 + 集成测试，embedded-postgres 真实 PG）。
2. **门禁与摘要**：`python3 tools/check_specs.py`；用门禁自身函数复算 spec_digest/code_digest，与 `evidence/task-001-contract.json`、`evidence/task-001-integration.json` 逐字比对，log 与 JSON 声明互核。
3. **逐条源码走读 + 会变红分析**：读改动的 `slc001.test.mjs`、`contract.test.mjs`、`contract.ts`、`routes.ts`、`package.json`/`package-lock.json`、`repository.ts`/`cursor.ts`/`errors.ts`/`app.ts`/`harness.mjs`，对每条新断言推演"若对应行为被破坏，断言是否会红"；辅以 3 项只读探针（verify-toolchain 模块解析、dist/cursor.js 过期游标构造签名有效性、`Number(undefined)>=1` 断言敏感性）。未对实现做破坏性变异（不得修改既有文件），红例结论为源码级推演 + 探针佐证。
4. **范围核对**：项目无 git 历史（family-health 为 /workspace/t3dev 仓库的未跟踪目录），以第一轮审查时间戳之后的文件 mtime 清单 + 门禁 SHA 核对改动集与 allowed_paths。

全部命令与原始输出见 [evidence/task-001-review-2.log](../evidence/task-001-review-2.log)。

## 二、运行结果

| 检查 | 结果 |
|---|---|
| `npm test` 第 1 轮 | build ✔ + 契约 4/4 + 集成 14/14 = **18/18**，exit 0；**AC-011 耗时 3397ms** |
| `npm test` 第 2 轮 | **18/18**，exit 0；**AC-011 耗时 3657ms** |
| AC-011 等锁分支真实执行 | 两轮 PG 日志均含 `still waiting for ShareLock … after 1000ms` 与 3 秒后 `canceling statement due to lock timeout`（insert into idempotency_keys），确定性 409 分支每轮都执行，非空转 |
| 门禁 `check_specs.py` | PASS；SPEC_SHA256=82fffdbb…、TASK_DEFINITIONS_SHA256=1f825e0a…，与任务书给定值一致 |
| 摘要复算 | spec=82fffdbb…、code=**0b020d2d618fb29cb45bf778787480ecd2fb64c84ed034ce1df220a755791281**，与 contract.json、integration.json **逐字一致**；两份 log 的通过数/`exit_code=0` 与 JSON 声明一致 |
| 只读探针 1 | `services/api/scripts` 位置解析 embedded-postgres → **MODULE_NOT_FOUND**；其第 14 行清单读取 → ENOENT（→ IR2-01） |
| 只读探针 2 | 用 `dist/cursor.js` 构造的过期游标**签名有效**（decodeCursor 返回原载荷，篡改签名仍被拒）→ AC-009 的 422 只能来自 exp 检查，用例非空转 |
| 只读探针 3 | `Number(undefined) >= 1 === false` → Retry-After 头缺失时 AC-011 断言必红 |
| 范围核对 | 修复波次（13:51:50–13:53:14）仅触及 `services/api/{src/contract.ts, src/http/routes.ts, package.json, package-lock.json}` 与 `tests/integration/{slc001.test.mjs, contract.test.mjs}`，均在 allowed_paths 内；另按流程重生成了 evidence/ 下两层任务证据；specs/、tools/、templates/、AGENTS.md 无任何改动（门禁 SHA 一致佐证）；`src/http/contract.generated.json` 为构建再生成物（契约测试逐字节验证一致） |

证据链完整性：两层证据 JSON 的 timestamp（13:54:44+08:00）晚于全部修复文件 mtime（≤13:53:14），即**证据绑定的是修复后代码**；integration.json 注明"连续 5 轮 18/18 稳定"为实现者声明，本轮未逐一复核其历史轮次，但自跑 2 轮与其证据输出形态一致。

## 三、第一轮发现逐条核实

| ID | 处置声明 | 核实结论 | 会变红分析（抽查） |
|---|---|---|---|
| IR1-01 409 处理中无覆盖 | AC-011 末尾新增确定性用例 | **resolved** ✔ | 55P03 映射被破坏 → `ok(waited,409)` 红；Retry-After 缺失 → `Number(undefined)>=1` 红（探针 3）；等锁 <2.5s 红（lock_timeout 为服务端 3s 强制值）；泄露对象字段 → 键集合 deepEqual 红；409 路径误建对象 → 末尾"患者数=2"红 |
| IR1-02 过期游标无覆盖 | AC-009 重签过期 + 未来对照 | **resolved** ✔ | 删去 routes.ts:126 的 `exp >= now()` 检查 → 游标全绑定项成立、查询 200 → `ok(exp,422)` 红；对照 200 排除"载荷构造错"假象（探针 2 证签名有效） |
| IR1-03 缓存键无 operationId | validateParam 加 id/location | **resolved** ✔（残留见 IR2-02） | 缓存键退回按字段名 → 现有断言**无一变红**（当前契约无同名字段对，黑盒不可构造） |
| IR1-04 X-Request-Id 契约外语义 | 未改实现，延后契约变更 | **open（延后，可接受）** | 判断见第五节 |
| IR1-05 翻页/重放计数缺口 | AC-004 走完 + AC-007 计数 | **resolved** ✔ | 漏页/重页 → 合并长度/集合/排序 deepEqual 红；游标链不终止 → `pages<5` 红；重放新增任何行 → counts(h)（families/patients/memberships/idem 四表）deepEqual 红 |
| IR1-06 冗余依赖声明 | package.json+lock 移除，npm ci 后通过 | **resolved** ✔（遗留见 IR2-01） | 若 embedded-postgres 仍在 services/api 依赖 → 本复审的 lock grep 与 node_modules 清单即为反证；脚本遗留失效单列 IR2-01 |

IR1-01 细节确认：情形 1（未提交占键）命中的是 `idempotency_keys` 主键 `(account_id, operation, family_id, key)`（migrations.ts:58）上的唯一索引等待，PG 日志逐字可见；情形 2（已提交 in_progress 残留）命中 `repository.ts:149` 的 `status !== 'completed' → IDEMPOTENCY_IN_PROGRESS`（与指纹无关，符合"服务崩溃残留"语义），删除占键后 fresh 201、`recovered.id ≠ afterRelease.id`、患者数=2，闭环。**未发现新引入的空转断言**；时序上 `>=2500ms` 断言以服务端 3s lock_timeout 为锚，非调度依赖，无 CI 抖动风险（只可能在有人把 lock_timeout 降到 2.5s 以下时红，而那是行为变更，本应红）。代价是套件每轮 +约 3s，可接受。

IR1-03 细节确认：`contract.ts:98` 缓存键 `param:${id}:${location}:${field}`，`contract.ts:96` 未定义参数抛错；全部调用点（routes.ts:43、119；contract.test.mjs:104–116）已同步，新增 `assert.throws(/契约未定义参数/)`（contract.test.mjs:116）。判定为源码级修复完成；"缓存键本身无回归护栏"单列 IR2-02（当前契约形态下黑盒红例不可构造，属固有限制而非修复缺陷）。

## 四、新发现（本轮起 id 前缀 IR2-，作用域限本记录 EV-TASK-001-REVIEW-2；与 reviews/001-baseline.md 历史使用的 IR2-01~05 编号无关联）

| ID | 严重度 | 阻断 | 状态 | 标题 |
|---|---|---|---|---|
| IR2-01 | low | 否 | open | IR1-06 修复遗留 `services/api/scripts/verify-toolchain.mjs` 不可运行，DEC-010 工具链证据（toolchain-001.json）失去再生路径 |

细节：脚本第 7 行 `require('embedded-postgres')` 现为 MODULE_NOT_FOUND、第 14 行清单读取 ENOENT（探针实测）；该包已从 services/api 解析链上消失，tests/integration/node_modules 不在其祖先链。脚本不在 npm test 内，18/18 不受影响；但它是 evidence/README.md 与 DEC-010 明文记载的工具链证据生产者，"依赖移除"与"证据可再生"之间出现了断裂。修复属 allowed_paths（services/api/），建议本任务内顺手完成：require 基准改指 tests/integration/node_modules，或删去该步骤并把 PG 启动验证职责指向集成测试夹具；如认为 DEC-010 语义受影响，按 templates/change.md 附注；修正后重跑刷新 toolchain 证据。

| ID | 严重度 | 阻断 | 状态 | 标题 |
|---|---|---|---|---|
| IR2-02 | low | 否 | open | IR1-03 的缓存键修复无回归锁定断言（当前契约无同名字段对，黑盒红例不可构造） |

细节与建议见上表核实栏；不判修复不完整，仅记录"正确性目前仅由源码保证"。后续契约出现同名参数不同 schema 时补跨操作隔离断言，或届时以白盒断言锁定缓存键格式。

## 五、对 IR1-04 延后处置的判断

**可接受，维持 open 非阻断。**理由：

1. **程序正确**：AGENTS.md 执行约束 4/6 要求契约有歧义时走最小修订流程（templates/change.md），实现阶段不得为迁就实现改 specs——实现者不改 specs 而选择延后，恰是守规而非违规。
2. **风险有限**：X-Request-Id 是基础设施关联 ID，与契约不冲突（契约只在 Error.requestId 定义请求标识，探针 grep 确认 specs 无该响应头声明）；运维有益；且 harness.mjs:130 已对**每个错误响应**强制 `requestId === X-Request-Id`，该语义已有测试执行证据，不是无护栏的私造行为。
3. **条件**：延后不得变为静默遗失。本记录将其保持 status=open，构成仓库内的持久追踪；下次契约修订必须按 templates/change.md 补声明 X-Request-Id 响应头（或明确登记为不占契约的基础设施头），届时本条方可 closed。在此之前 TASK-001 的"实现不得私造契约语义"存在一处已登记的、带测试护栏的例外。

## 六、结论

**verdict: ready**。第一轮 6 条发现：IR1-01/02/03/05/06 **resolved**（逐条源码+实跑核实，新断言均有真实红例路径，非空转；AC-011 的 409 分支由确定性用例每轮真实执行），IR1-04 **open**（延后处置可接受，见第五节）。本轮新发现 **2 条 open 非阻断**（IR2-01 依赖移除遗留脚本失效、IR2-02 缓存键修复无回归护栏），0 条 blocking。两层证据（contract/integration）摘要与本轮复算逐字一致、绑定修复后代码，18/18 两轮稳定，门禁 PASS，改动集未越 allowed_paths，规约零漂移。TASK-001 维持可标记 ready/done 的状态，IR2-01 建议随收尾顺手修复。

未验证事项（如实声明）：实现者声明的"连续 5 轮稳定"历史轮次未逐一复核（本轮自跑 2 轮一致）；未对实现做破坏性变异实跑（红例为源码推演 + 只读探针佐证）；真实登录供应商（DEC-005 未决）与真机仍不在本切片声明范围。
