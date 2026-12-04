# TASK-001 实现独立审查 · 第十一轮（增量：CHG-008 规约批次 c55a2ea + 实现提交 ff807f2，仅测试；含 b9b27a0/439bc8f 收口提交复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-05 |
| HEAD | 439bc8f（439bc8fd71fb919dcb8134c7f9bfbf15893a3b99）；受跟踪文件无改动；本轮增量 = `git diff 829e02a ff807f2`（c55a2ea 规约批次 + ff807f2 实现提交）；ff807f2 后另有 b9b27a0/439bc8f 两个收口提交，已复核均不在代码快照与 TASKDEF 内 |
| SPEC_SHA256 | 23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416（实算一致；旧 6f0bffd4…） |
| TASK_DEFINITIONS_SHA256 | bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d（实算一致；TASK-001 定义字段未变——TASKDEF 变化来自 CHG-008 对 TASK-002/005/006 的门槛调整与新立 TASK-007/008） |
| TASK-001 CODE | 0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9（与 TASK-003/004 同 allowed_paths 同值，实算复核一致；旧 1b8ab15c…，变化仅来自新增测试） |
| 本轮问题 | IR10I-01（解析器统一改变 SLC-001 对契约外输入的角落行为）用新用例钉住；CHG-008 幂等重放澄清对 SLC-001 共享层（createFamily/createPatient、幂等存储、解析器）的一致性复核；判定：slc001 既有 14 用例是否未被削弱、重绑证据是否真实。 |
| 命令与输出 | 全文见 [evidence/task-004-review-3.log](../evidence/task-004-review-3.log)（与 TASK-003 第四轮、TASK-004 第三轮共用） |
| 结论 | **verdict: ready**（0 阻断；累计 open 非阻断项维持不变；IR10I-01 本轮转 resolved；新增 1 条 info IR11I-01，与 TASK-003 IR3-08 / TASK-004 IR4-05 同源） |

## A. 增量逐文件核对 —— 通过

- `git diff 829e02a ff807f2 --stat` 共 13 文件：**services/api/（含 routes.ts、cursor.ts、errors.ts、contract.ts、repository.ts、auth.ts 等共享层）、apps/android/、tools/、specs/contracts/ 均无 diff（实查为空）**。SLC-001 四操作与全部共享组件原样。
- `slc001.test.mjs` 仅新增 1 个用例（:363 起，+24 行），14 个既有用例断言逐字节未动——没有顺手改弱既有断言；harness.mjs、package.json 不在 diff 中；tests/android/README.md 一行归属更新（不在代码摘要内）。
- b9b27a0/439bc8f 不触 services/api 与 tests/integration（`git show --stat` 复核）；HEAD 上三摘要复算与任务书一致。
- 服务端源码零改动属实；`npm run build` 后生成物 `git diff --exit-code src/http/contract.generated.json` 无输出（source 4053883bcf0c… 不变，openapi.json 未改——SLC-001 契约面逐字节未动）。

## B. 共享层口径复核（CHG-008 对 TASK-001 范围的影响）—— 一致

- 解析器（app.ts :84–99，零改动）：`removeAllContentTypeParsers()` + `'*'` 解析器——空体→undefined（`validateJsonBody` 对要求请求体的操作回 400 BAD_REQUEST）、否则 JSON.parse（语法错误 FST_ERR_CTP_INVALID_JSON_BODY → setErrorHandler 的 FST_ERR_CTP 分支 → 400 BAD_REQUEST 不回显）、非对象体由 validateBody → 422 `[{field:'body',reason:'invalid'}]`。与 slc001 新用例断言逐项一致。
- 幂等重放澄清句（切片 002）对共享注册层的 createFamily（routes.ts :61，重放前重验所建家庭资格）与 createPatient（:84，资格先于占键）成立；claimIdempotency（repository.ts :130）墓碑 404、purge.ts 资料级墓碑路径与 `x-idempotency.deletion` 一致——TASK-001 范围内无资料级删除（家庭/患者无删除面），澄清句不改变 SLC-001 行为，纯规约落文。
- 会话级键（createUploadSession 属共享层证据面）：硬删路径与既有 slc002:717 用例钉住的「同键再来是全新会话」一致；与新澄清句的广读存在措辞张力，记 **IR11I-01**（info 备查，见 F）。

## C. 测试审查与变异验证 —— IR10I-01 被真实钉住

新用例（slc001 :363 起）逐断言核对：`text/plain` 合法 JSON 体建患者 → 201、`Idempotency-Replayed: false`（契约在 201 声明该头）、可读回；`text/plain` 与 `application/x-www-form-urlencoded` 两种类型下：语法错误 400 BAD_REQUEST、非对象（`"小禾"`）422 且 `violations` 恰为 `[{field:'body',reason:'invalid'}]`、空体 400 BAD_REQUEST。断言的正是上轮 IR10I-01 记录的角落行为 + 错误映射，名实相符。

变异验证（/tmp/fh-rev-r9 副本 @ ff807f2，控制组三条新用例全绿；完整记录见共用日志）：

| 组 | 改动 | 预期 | 实际 |
|---|---|---|---|
| MUT-1 | 删 `removeAllContentTypeParsers()` 与 `'*'` 解析器（恢复内置解析器） | 用例红 | ✔ 红于 `ok(created, 201)`：text/plain 合法 JSON 体 → 422 `{"violations":[{"field":"body","reason":"invalid"}]}`（内置 text/plain 解析器给字符串体）——exit 1 |
| MUT-2 | 空体分支改 `done(null, {})` | 「空体 400」红 | ✔ 红于 `ok(empty, 400)`：空体 POST patients → 422 `{"violations":[{"field":"displayName","reason":"required"}]}`——exit 1 |
| MUT-1b/3/4 | 面向 slc002 / slc002-review 用例（同一解析器与重放机制） | — | 见 TASK-003 / TASK-004 报告；与本用例共享被测解析层 |

- 被测行为一改即红：MUT-1（解析器身份）与 MUT-2（空体语义）分别命中用例的两条腿；语法错误 400 与非对象 422 断言在 MUT-1 下因用例在首断言失败未及执行，但其映射由 `setErrorHandler` 的 FST_ERR_CTP 分支与 validateBody 决定，且 MUT-1 已证明整条非 JSON 解析路径被钉住（解析器身份回退即 422 而非 201）。
- DELETE + application/json 空体角落（IR10I-01 的另一处，属操作 9）：由 slc002 新用例钉住（MUT-1b 红于 DELETE 400≠200），同一解析器，见 TASK-003 报告。

## D. 回归与逐用例比对 —— 一致

`/tmp/fh-clean` @ ff807f2：build exit 0、契约 4/4、集成 43/43（INTEGRATION_EXIT=0）、生成物逐字节未变；43 个用例标题与 `evidence/task-001-integration.log` diff 为空；slc001 逐文件复核 15/15（14 既有 + 1 新），既有 14 个用例全绿。AC-010 的 frameworkErrors 断言（IR3-01/IR8I-01 修复体）在位且复跑通过。

## E. 证据核对 —— 通过

task-001-contract/integration 两份重绑 JSON：spec_digest=23993a92…、code_digest=0ffddea6…（与复算一致）；exit_code=0；timestamp=2026-12-05T00:40:02+08:00 = .log mtime；output_path 存在；cases（integration = AC-001~014 共 14 项）前缀匹配日志标题 missing=0，contract cases（AC-009/010 语义标注）与契约日志 4 个 ✔ 一致；environment 与日志内证互证（/tmp/fh-clean、source 4053883bcf0c… = 实算 sha256(openapi.json)），无「本机/干净检出」冒充；note 尾段（text/urlencoded 下解析口径、slc001 15/15、合计 43/43、服务端源码零改动）属实。门禁 13 FAIL（TASK-001 ×3 来自 task-001-review-10 绑旧摘要）与 unittest test_baseline 1 失败为换绑前预期中间态，不计 finding。

## F. 累计 findings（本轮状态，沿用既有 disposition）

| id | severity | blocking | status | title | detail | recommendation | review_rounds |
|---|---|---|---|---|---|---|---|
| IR8I-01 | info | 否 | resolved（维持） | 畸形 URL 绕过统一错误处理（=IR3-01） | frameworkErrors 修复体未回退，AC-010 断言在位且复跑通过 | 无 | 8,9,10,11 |
| IR9I-01 | info | 否 | open（维持） | 共享层事项与 TASK-003 第二轮同源 | IR3-05（日志含路径文本，app.ts:72 未改仍在）与 IR3T-04（slc001 新用例未补直连注入两项断言）维持备查；IR3-06 已清理维持 | 随 TASK-003 台账处置 | 9,10,11 |
| IR2-02 | low | 否 | open（维持） | 缓存键修复无回归锁定断言（固有限制） | contract.ts 本轮零改动；黑盒红例仍不可构造 | 维持 | 2~11 |
| IR4-04 | info | 否 | open（维持） | 范围外/排除面内变化不作废任务证据（CHG-004 有意边界；TASK-001 台账口径） | 有意边界，本轮无相关改动 | 维持 | 2~11 |
| IR5-04 | info | 否 | open（维持） | 排除面无结构钉住（与 IR4-04 同族） | 有意边界，本轮无相关改动 | 维持 | 2~11 |
| IR7I-03 | info | 否 | open（维持） | 生成器 deref 丢弃 $ref 同级键（既有语义） | gen-contract.mjs 本轮零改动，接受备查不变 | 维持 | 7,8,9,10,11 |
| IR10I-01 | info | 否 | **resolved（本轮核实）** | 解析器统一改变 SLC-001 对契约外输入的角落行为 | 上轮建议「下次触碰 tests/integration 时补断言钉住」已兑现：slc001 新用例钉住 text/plain 等非 JSON Content-Type 的合法 JSON 体按 JSON 解析（201 + 重放头 false + 可读回）与 400/422/空体 400 映射（MUT-1/MUT-2 变异证明）；DELETE 空体角落由 slc002 新用例钉住（MUT-1b）；契约合规客户端行为零变化（复跑 43/43） | 无 | 10,11 |
| IR11I-01（新） | info | 否 | open（备查） | 切片 002 新澄清句「对象被清除时…之后同键 404」的「对象」广读覆盖会话级键时与既有钉住行为有措辞张力 | 会话键为硬删（x-idempotency.deletion 明文），slc002:717 既有用例钉住「同键再来是全新会话」；实现与契约一致，无代码问题；与 IR3-08 / IR4-05 同源一件事 | 下次触碰规约时把「对象」收紧为「资料」或补会话例外一句 | 11 |

说明：历轮已 resolved 的 IR1-01/02/03/05/06、IR2-01、IR1-04（CHG-004）、IR4I-01/02/03、IR5I-01、IR6I-01/02、IR7I-01/02 维持原状态，历轮报告已核，本轮共享层零改动不重审。本轮规约批次（TASK-002/005/006 门槛调整、TASK-007/008 新立、AC-403 归属）不触 TASK-001 定义字段与 SLC-001 行为，属 DEC-022 授权范围，已经独立就绪复核（reviews/008-readiness-rebind.md，不在本轮范围）。

无阻断项：无假 PASS/假证据（slc001 15/15 独立复得、六份 JSON 与日志内证互证、生成物逐字节未变独立复现）、无规约内部硬矛盾（IR11I-01 为措辞级备查）、无硬规则违反（审查全程只读仓库，仅新建本报告与共用日志；变异/复跑在 /tmp 副本完成，副本已删）。

## 结论

SLC-001 四操作在本轮增量（规约澄清 + 仅测试）后行为未变：共享层零改动、slc001 既有 14 用例断言逐字节未动且 15/15 全绿；IR10I-01 经双角落新用例与两组变异（MUT-1/MUT-2）证明已钉住；重绑证据真实且绑定当前摘要，独立复跑一致。**verdict: TASK-001 = ready**（0 阻断；1 条 resolved 转出、1 条 info 新增备查）；收口由主代理新建 task-001-review-11.json（绑定 SPEC 23993a92… / CODE 0ffddea6…，引用本报告与共用日志），届时 TASK-001 的 3 条门禁 FAIL 应清零。
