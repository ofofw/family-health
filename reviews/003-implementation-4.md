# TASK-003 实现独立审查 · 第四轮（增量：CHG-008 规约批次 c55a2ea + 实现提交 ff807f2，仅测试；含 b9b27a0/439bc8f 收口提交复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-05 |
| HEAD | 439bc8f（439bc8fd71fb919dcb8134c7f9bfbf15893a3b99）；受跟踪文件无改动；本轮增量 = `git diff 829e02a ff807f2`（c55a2ea 规约批次 + ff807f2 实现提交）；ff807f2 后另有 b9b27a0/439bc8f 两个收口提交，已复核均不在代码快照与 TASKDEF 内 |
| SPEC_SHA256 | 23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416（实算一致；旧 6f0bffd4…） |
| TASK_DEFINITIONS_SHA256 | bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d（实算一致；TASK-003 定义字段未变——本轮规约批次改的是 TASK-002/005/006 完成门槛与新立 TASK-007/008，不触 TASK-003） |
| TASK-003 CODE | 0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9（与 TASK-001/004 同 allowed_paths 同值，实算复核一致；旧 1b8ab15c…，变化仅来自新增测试） |
| 本轮问题 | IR3-07（解析器统一后操作 1–10 对契约外输入的角落行为）用新用例钉住；CHG-008 的幂等重放澄清（IR4-02 同一句规约）落在切片 002，对 TASK-003 范围操作（1–10）的一致性复核；判定：slc002 既有 11 用例是否未被削弱、澄清句与实现是否一致、重绑证据是否真实。 |
| 命令与输出 | 全文见 [evidence/task-004-review-3.log](../evidence/task-004-review-3.log)（与 TASK-001 第十一轮、TASK-004 第三轮共用） |
| 结论 | **verdict: ready**（0 阻断；上轮 11 条：6 resolved 维持、5 open 维持无恶化；IR3-07 本轮转 resolved；新增 1 条 info IR3-08，与 TASK-004 IR4-05 / TASK-001 IR11I-01 同源） |

## A. 增量逐文件核对 —— 通过

- `git diff 829e02a ff807f2 --stat` 共 13 文件：services/api/、apps/android/、tools/、specs/contracts/ 均无 diff（实查为空）；代码侧仅三个测试文件（各只新增 1 个用例，slc002-review 另有 purgeDueDocuments import）与 tests/android/README.md 一行归属更新——**无任何既有断言改动**。
- `slc002.test.mjs` 新用例（:574 起）：deleteDocument 带 `Content-Type: application/json` 空体照常受理——200、`status: deleted`、`version = v+1`、详情转 404。逐行核对：quickUpload 走标准 harness 流程；DELETE 经 `h.api(..., { bytes: Buffer.alloc(0), contentType: 'application/json' })` 发出该头与空体。
- b9b27a0/439bc8f 不触 services/api 与 tests/integration（`git show --stat` 复核）；HEAD 上三摘要复算与任务书一致。
- 服务端源码零改动属实；`npm run build` 后生成物 `git diff --exit-code` 无输出（source 4053883bcf0c… 不变，openapi.json 未改——操作 1–10 的契约面逐字节未动）。

## B. 澄清句与操作 1–10 的一致性 —— 一致（IR4-02 对 TASK-003 范围的复核）

CHG-008 落进切片 002 的幂等重放澄清句覆盖的操作里，属 TASK-003 范围（操作 1–10）的是 createUploadSession、restoreDocument、completeUpload 例外与 createFamily/createPatient（共享注册层）：

- createUploadSession（documents.ts :73）：资格 → 字段校验 → 占键 → 重放直接回原响应；「只先验证资格与幂等记录仍在即回放」成立。
- restoreDocument（documents.ts :447）：重放用 `getVisibleDocument`（含回收站、只排已清除）——与 CHG-007 已定规则及切片 :29 既有句逐字一致，本轮澄清句未改动该语义。
- completeUpload 例外：replaySaved 要求 `d.status === 'active'`，资料已删除/已清除按 404——与「明文例外只有 completeUpload（资料已删除或已清除按 404）」一致（AC-108 既有用例仍绿）。
- createFamily/createPatient（routes.ts :61/:84）：重放前重验资格/资格先于占键，一致。
- 会话级键清除路径：`purgeExpiredUploadSessions` 硬删键记录（`x-idempotency.deletion` 明文「上传会话级键记录随会话过期后 30 天清除」），之后同键为全新会话——slc002:717 既有用例（本批之前）钉住「同键再来是全新会话（不是重放）」。新澄清句用「对象」一词，广读时会与之产生措辞张力，记 **IR3-08**（info 非阻断，见 F）；按句子上下文（枚举五个文档级操作、回收站语境）读自洽，实现与契约一致。

## C. 测试审查与变异验证 —— IR3-07 被真实钉住

变异验证（/tmp/fh-rev-r9 副本 @ ff807f2，控制组三条新用例全绿；完整记录见共用日志）：

| 组 | 改动 | 预期 | 实际 |
|---|---|---|---|
| MUT-1 | 删 `removeAllContentTypeParsers()` 与 `'*'` 解析器（恢复内置解析器） | 两条「请求体解析口径」用例红 | ✔ slc001 红于 `ok(created, 201)`（text/plain 合法 JSON → 422 body invalid）；✔ slc002 红于夹具 quickUpload 的 `ok(created, 201)`（harness `body:` 分支不带 Content-Type，内置解析器下无 CT 合法 JSON 体 → 400 BAD_REQUEST）——用例必红但红在 setup 步骤 |
| MUT-1b | 保留统一解析器，空体分支改抛 FST_ERR_CTP_EMPTY_JSON_BODY（模拟内置空 JSON 体 400） | slc002 用例红 | ✔ 红在 `ok(del, 200)` 本身——DELETE …documents/:id?expectedVersion=1 → 400 BAD_REQUEST；证明 deleteDocument 空体确实流经统一解析器的空体分支 |
| MUT-2 | 空体分支改 `done(null, {})` | slc001「空体 400」红 | ✔ 红于 `ok(empty, 400)`：空体 POST patients → 422 `{"violations":[{"field":"displayName","reason":"required"}]}` |
| MUT-3 | confirmObservations 锁定挪到占键前 | TASK-004 范围用例红 | ✔（详见 TASK-004 报告；同一解析器与重放机制，不赘） |
| MUT-4a/4b | 清除任务不墓碑化键记录（±重放分支跳过对象检查） | 清除后 404 段红 | 4a 仍绿（双保险，如实记录）；4b 红于 201≠404（详见 TASK-004 报告） |

- deleteDocument 空体用例是否真经统一解析器：是。harness 的 `bytes`+`contentType` 设置 `payload.headers['content-type']` 并以 `Buffer.alloc(0)` 作 payload（light-my-request 按长度发 Content-Length: 0）；MUT-1b 实证解析器空体分支对该请求执行（空体改抛错即 400），证明该头+空体到达解析器并被其「空体=无请求体」分支放行。
- 澄清句、app.ts :84–99 注释与新用例三者口径一致：无请求体的 DELETE 类操作无论 Content-Length: 0 还是不带 Content-Type 都一样受理。

## D. 回归与既有用例未削弱 —— 一致

`/tmp/fh-clean` @ ff807f2：build exit 0、契约 4/4、集成 43/43、生成物逐字节未变；43 个用例标题与重绑日志 diff 为空；slc002 逐文件复核 12/12（11 既有 + 1 新），既有 11 个用例断言逐字节未动且全绿——「操作 1–10 行为断言未变」属实。

## E. 证据核对 —— 通过

task-003-contract/integration 两份重绑 JSON：spec_digest=23993a92…、code_digest=0ffddea6…（与复算一致）；exit_code=0；timestamp=2026-12-05T00:40:02+08:00 = .log mtime；output_path 存在；cases（integration = AC-101/107/108/113/114/117/118）前缀匹配日志标题 missing=0；environment 与日志内证互证（/tmp/fh-clean、source 4053883bcf0c…）；note 尾段（deleteDocument 空体用例、slc002 12/12、合计 43/43、服务端源码零改动）属实。门禁 13 FAIL / unittest test_baseline 1 失败为换绑前预期中间态，不计 finding。

## F. 累计 findings（本轮状态，沿用既有 disposition）

| id | severity | blocking | status | title | detail | recommendation | review_rounds |
|---|---|---|---|---|---|---|---|
| IR3-01 | medium | 否 | resolved（维持） | 畸形 URL 绕过统一错误处理 | frameworkErrors 修复体在位（app.ts 本轮零改动）；复跑含 AC-010 全绿 | 无 | 1,2,3,4 |
| IR3-02 | low | 否 | resolved（维持） | verifying 会话状态不可达 | bf63966 澄清在位，实现一致；本轮无相关改动 | 无 | 1,2,3,4 |
| IR3-03 | info | 否 | open（备查，维持） | 竞态路径孤儿存储对象（GC 巡检预留未启用） | purge.ts 仓库内零改动（本轮仅变异实验触及副本），无恶化 | 保持预留；巡检启用另行登记 | 1,2,3,4 |
| IR3-04 | info | 否 | resolved（维持） | restoreDocument 重放读法 | 澄清文本在位且经本轮 CHG-008 再确认（B 节）；documents.ts :448-452 未变 | 无 | 1,2,3,4 |
| IR3T-01 | low | 否 | resolved（维持） | 删除/清除后重放 404 的用例 | AC-108 断言原样，复跑通过；本轮新增的 IR4-02 用例进一步覆盖五类写入清除后 404 | 无 | 1,2,3,4 |
| IR3T-02 | info | 否 | open（备查，维持） | SLC-002 幂等冲突/并发与 v1/v2 游标互斥无直接用例 | 本轮新增用例属重放语义，不覆盖冲突/并发面；共享机制覆盖不变 | 下次触碰 tests/integration 时评估 | 1,2,3,4 |
| IR3T-03 | info | 否 | resolved（维持） | AC-117 注释与断言不符 | 修正后注释在位，slc002 既有用例零改动 | 无 | 1,2,3,4 |
| IR3-05 | info | 否 | open（维持） | 框架错误日志含攻击者可控路径文本 | onFrameworkError 的 `req.log.warn({ err })` 仍在（app.ts:72）；接受备查不变 | 保持备查（不泄给客户端，日志面） | 2,3,4 |
| IR3-06 | info | 否 | resolved（维持） | 重绑证据 environment 残留 | 本轮六份 JSON environment 单句无残留（逐字核对） | 无 | 2,3,4 |
| IR3T-04 | info | 否 | open（备查，维持） | AC-010 直连注入块未断言 requestId↔头相等与头长度 | slc001 新用例未触及该两项；维持「下次触碰 tests/integration 时补」 | 同上 | 2,3,4 |
| IR3-07 | info | 否 | **resolved（本轮核实）** | 解析器统一改变操作 1–10 对契约外输入的角落行为 | 两角落已钉住：slc002 新用例（DELETE + application/json 空体受理，MUT-1/MUT-1b 变异证明）与 slc001 新用例（text/plain 合法 JSON 按 JSON 解析及 400/422/空体 400 映射，MUT-1/MUT-2 变异证明）；与 app.ts 注释意图一致，契约合规客户端零变化（复跑 43/43） | 无 | 3,4 |
| IR3-08（新） | info | 否 | open（备查） | 切片 002 新澄清句「对象被清除时…之后同键 404」的「对象」广读覆盖会话级键时与既有钉住行为有措辞张力 | 会话键为硬删（x-idempotency.deletion 明文），slc002:717 既有用例钉住「同键再来是全新会话」；实现与契约一致；与 IR4-05 / IR11I-01 同源一件事 | 下次触碰规约时把「对象」收紧为「资料」或补会话例外一句 | 4 |

无阻断项：无假 PASS/假证据、无规约内部硬矛盾、无硬规则违反（审查全程只读仓库，仅新建本报告与共用日志；变异/复跑在 /tmp 副本完成，副本已删）。

## 结论

操作 1–10 在本轮增量（规约澄清 + 仅测试）后行为未变：服务端源码与生成物零改动、slc002 既有 11 用例断言逐字节未动且 12/12 全绿；IR3-07 经双角落新用例与三组变异（MUT-1/1b/2）证明已钉住；澄清句与实现一致（IR3-08 为措辞级备查）；重绑证据真实且绑定当前摘要。**verdict: TASK-003 = ready**（0 阻断；1 条 resolved 转出、1 条 info 新增备查）；收口由主代理新建 task-003-review-4.json（绑定 SPEC 23993a92… / CODE 0ffddea6…，引用本报告与共用日志），届时 TASK-003 的 3 条门禁 FAIL 应清零。
