# TASK-001 第三轮独立复审报告（review round 3）

- 审查者：claude-sonnet-5-5 via T3 delegate，独立于实现代理
- 日期：2026-12-01T14:16:39+08:00（完成）
- 范围：仅核实第二轮 IR2-01 修复（`services/api/scripts/verify-toolchain.mjs` 重写）未引入问题，并确认证据链当前有效
- 输入：`evidence/task-001-review-2.json`（verdict ready；IR1-04 open 延后；IR2-01/02 open low）
- 输出：`evidence/task-001-review-3.log`、`evidence/task-001-review-3.json`、本报告
- 结论：**verdict = ready**。无 blocking 发现；IR2-01 确认 resolved；IR1-04、IR2-02 维持 open（均非阻断）；新发现 IR3-01（low、非阻断、open）。

## 1. 方法

本轮为窄范围复审，全部命令与输出逐条记录于 `evidence/task-001-review-3.log`：

1. **通读重写后的脚本** `services/api/scripts/verify-toolchain.mjs`，对照两份 package.json 核对依赖归属与版本解析逻辑；
2. **独立复跑脚本**（以新路径 `/tmp/toolchain-verify-r3.json`，不触碰 evidence/ 下任何文件，stdout/stderr 分离）；
3. **`npm test` 两轮** + **规约门禁** `python3 tools/check_specs.py` + **摘要复算**；
4. **程序化比对**（不靠肉眼比对十六进制串）：两份实现证据 JSON 的 spec_digest/code_digest 对复算值、`toolchain-002.json` 对 `toolchain-002.log` 内嵌 JSON、日志中全部 64 位十六进制串回查；
5. **范围核对**：`find -newermt`（review-2 完成时刻 14:01:38 为界）列出其后改动文件并按 allowed_paths 分类；
6. **不变点确认**：`src/contract.ts` 的 `validateParam` 与 `tests/integration/slc001.test.mjs` AC-009/AC-011 以 mtime + 内容比对确认第二轮之后未改动；
7. `npm ls` 双包交叉核对版本；`evidence/README.md` 描述与事实核对；IR1-04 事实复核。

过程说明：复审开始时有一次 shell 未真正 `cd` 导致 npm 在错误目录运行的无效尝试（npm ENOENT，**无任何测试执行**），该尝试已作废，未计入日志的命令记录（日志头部已注明）；其后所有日志记录均真实执行。

## 2. 运行结果

| 检查 | 结果 |
|---|---|
| `npm test` 第 1 轮 | 契约 4/4 + 集成 14/14（合计 18/18），exit_code=0 |
| `npm test` 第 2 轮 | 同上 18/18，exit_code=0 |
| 门禁 `check_specs.py` | **PASS**，`SPEC_SHA256=82fffdbbb802567e5341940aae7e74301b7589ca37516d60c7626c12c92a44d9`（与任务声明一致） |
| 摘要复算 | spec=`82fffdbbb802567e5341940aae7e74301b7589ca37516d60c7626c12c92a44d9`，code=`1eba3783bd6186460a04a56484a553674942ea3896f92648f785cd704a77d9d5` |
| 摘要比对 | `task-001-contract.json`、`task-001-integration.json` 的 spec_digest/code_digest 与复算值**逐字相同**（程序化比对，全部 PASS） |
| 两轮 AC-011 | 均真实执行确定性 409 分支（PG 日志含 `canceling statement due to lock timeout`，用例耗时 3379ms/3441ms） |

## 3. IR2-01 修复核实（结论：resolved）

**依赖归属与两份 package.json 一致。** 脚本经两个 createRequire 基准解析：`api` = services/api/package.json，`test` = tests/integration/package.json；`OWNERS` 清单（fastify/pg/ajv/ajv-formats/typescript → api，embedded-postgres → test）与 `services/api/package.json`（dependencies 4 项 + devDependencies typescript）和 `tests/integration/package.json`（devDependencies 含 embedded-postgres）逐项一致。

**版本解析健壮。** 从 `req.resolve(name)` 的入口文件向上逐级查找同名 package.json（按 `j.name === name` 匹配、不匹配则继续上行、文件系统根为终止条件），绕开了多数包 exports 不暴露 `./package.json` 的限制；六个包的解析结果均正确（见下表）。

**无任何路径仍隐含 embedded-postgres 属于 services/api。** 脚本内 embedded-postgres 仅经 `test` require 解析；`services/api/node_modules` 中 embedded* 目录数为 0（grep 复核）；审查者独立复跑时 PG 二进制路径来自 `tests/integration/node_modules/@embedded-postgres/linux-x64/native/bin/pg_ctl`（stderr 抓取确认）。

**独立复跑验证（审查者以显式新路径运行）：**

| 验证点 | 结果 |
|---|---|
| exit code | 0 |
| stdout | 纯 JSON（JSON.parse 成功）且与输出文件逐字一致 |
| 6 步 | start / connect_over_tcp / transaction_rollback / write_read / stop / tsc_available 全 ok，`ok: true` |
| `.data` 清理 | services/api/.data 不存在（运行前亦不存在） |
| PG 日志走向 | stderr（stdout 不含任何 [pg] 行） |
| 版本 | fastify 5.12.8、pg 8.23.1、ajv 8.20.0、ajv-formats 3.0.1、typescript 5.9.3（services/api，`npm ls` 一致）；embedded-postgres 19.0.0-beta.20（tests/integration，`npm ls` 一致） |

**实现者的刷新记录成立。** `evidence/toolchain-002.json` 与 `toolchain-002.log` 尾部内嵌 JSON 深度相等（程序化比较），全步骤 ok、版本与当前 node_modules 一致；`toolchain-001.json/.log` 原样保留（mtime 仍为 13:03）。诚实说明：实现者生成 toolchain-002 的那次运行本身未由审查者亲历（其日志命令行属实现者声明），但产物与本轮独立复跑逐项一致，且脚本当前可从当前依赖状态确定性再生该记录。

## 4. 证据链核对

- **两层实现证据**：`task-001-contract.json`、`task-001-integration.json`（时间戳 2026-12-01T06:06:10+00:00，即 14:06 +08:00，为本轮代码最终状态后重新生成）绑定 spec/code 摘要与复算值逐字相同 → **当前有效**。
- **规约未变**：门禁 SPEC_SHA256 与 review-2 记录的 spec_digest 一致；specs/、tools/、templates/ 无越界改动（mtime 与门禁佐证）。
- **代码未变（review-2 之后）**：review-2 后改动文件清单（find -newermt 14:01:38，排除 node_modules/dist）仅含：`services/api/scripts/verify-toolchain.mjs`（IR2-01 修复本体，allowed_paths 内）、`src/http/contract.generated.json`（npm test build 再生成产物，其逐字节一致性由契约测试第 1 条用例每轮验证）、evidence/ 与 reviews/ 文档。`contract.ts`、`routes.ts`、`slc001.test.mjs`、`contract.test.mjs` mtime 13:51:50–13:53:14，均早于 review-2 开始（13:56），**第二轮之后未再改动**。
- **不变点内容比对**：`contract.ts` 的 `validateParam` 签名 `(id, location, field, raw)`、缓存键 `param:${id}:${location}:${field}`（第 98 行）、契约未定义参数抛错（第 96 行）与 review-2 对 IR1-03 修复的描述一致；`slc001.test.mjs` AC-009（过期游标重签 422 + 未过期对照 200 + 篡改/非规范 base64url/页大小不一致矩阵）、AC-011（10 路并发恰一 fresh、确定性 409 两情形、清理后 fresh 201、末尾患者数=2 断言）与 review-2 对 IR1-01/02 修复的描述一致。**未改动确认。**
- **evidence/README.md 与事实一致**：两轮审查记录（第 1 轮 verdict ready IR1-01~06；第 2 轮 IR1-01/02/03/05/06 resolved、IR1-04 open 延后、新增 IR2-01/02）与 `task-001-review-2.json` 逐项相符；toolchain-002 段落（第 19 行）与实际产物相符；toolchain-001 保留声明与 mtime 相符。README 未提及本轮 review-3（本轮审查者无权修改现有文件，属交接事项，见 §7）。

## 5. 新发现

### IR3-01（low / 非阻断 / open）：verify-toolchain.mjs 缺省输出路径指向被保留的历史证据

- **事实**：脚本第 59 行 `outFile = process.argv[2] ?? '../../evidence/toolchain-001.json'`。不带参数运行会直接覆盖 `evidence/toolchain-001.json`（README 明言的"原始历史记录"），且脚本只写 JSON 不写 log，覆盖后证据对不再成对；缺省路径还相对 CWD，未按头部注释在 services/api 下执行时会把文件写到项目外。
- **缓解现状**：头部注释已警示"会覆盖历史证据；刷新证据时请传入新路径"；实现者本轮正确传参生成 toolchain-002；复审结束时 toolchain-001.* mtime 未变。故为低危操作风险，非功能缺陷。
- **建议**：缺省改为带时间戳的新文件（如 `../../evidence/toolchain-<时间戳>.json`），或拒绝覆盖已存在文件 / 要求显式传参；可与 IR2-02 同批低优先级处理。

除 IR3-01 外无新发现：脚本的归属解析、版本解析、stdout/stderr 分离、清理逻辑在独立复跑与源码走读中均无问题；两层测试、门禁、摘要链全部一致。

## 6. 携入发现状态（本轮核实后）

| ID | 状态 | 本轮核实 |
|---|---|---|
| IR1-04 | open（延后至下次契约修订） | app.ts:46 仍写 X-Request-Id，openapi.json 无声明（grep 计数 0），两文件未再改动——open 延后处置与事实一致，维持非阻断 |
| IR2-01 | **resolved** | §3 全部验证点通过，修复未引入新问题（覆盖风险另立 IR3-01） |
| IR2-02 | open（固有限制） | 缓存键与测试断言均保持 review-2 时状态，无回归亦无新增护栏必要——维持原判定 |

## 7. 结论与交接

- **verdict = ready**：TASK-001 的 contract、integration 两层证据与当前代码（code_digest `1eba3783…d9d5`）、当前规约（spec_digest `82fffdbb…a44d9`）绑定一致；`npm test` 两轮 18/18；IR2-01 修复核实为 resolved；无 blocking 发现。
- 本轮证据：`evidence/task-001-review-3.json`（id EV-TASK-001-REVIEW-3，cases AC-001~014）与 `evidence/task-001-review-3.log`。
- **交接事项（实现者后续动作，本轮审查者无权代改）**：
  1. `evidence/README.md` 增补第三轮审查与 IR3-01 记录（现为两轮 + toolchain-002）；
  2. `specs/tasks.json` 的 note 仍为"尚缺 independent_review 层，未标 done"（mtime 13:38，早于 review-2/3 完成），evidence 列表亦未引用审查记录——按 README"当前有效的是 tasks.json 中引用的那一份"的规则，实现者收到本报告后应更新引用并决定任务状态；
  3. IR1-04、IR2-02、IR3-01 三项 open（均 low、非阻断）随仓库持久跟踪，按各自 recommendation 在下次相应变更时处理。
- **未验证项（如实声明）**：实现者生成 toolchain-002 那次运行的过程本身（仅核验其产物，见 §3）；`npm ci` 全新重装路径（本轮直接使用现有 node_modules，依赖一致性由 package-lock + npm ls + 测试运行佐证）；真实登录（DEC-005 未决）与真机验收——两层证据与历轮审查一致地不覆盖此范围。
