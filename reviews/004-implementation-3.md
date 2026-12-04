# TASK-004 实现独立审查 · 第三轮（增量：CHG-008 规约批次 c55a2ea + 实现提交 ff807f2，仅测试；含 b9b27a0/439bc8f 收口提交复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理；未读实现者对话，按增量范围只读审查） |
| 日期 | 2026-12-05 |
| HEAD | 439bc8f（439bc8fd71fb919dcb8134c7f9bfbf15893a3b99）；受跟踪文件无改动；本轮增量 = `git diff 829e02a ff807f2`（c55a2ea 规约批次 + ff807f2 实现提交）；ff807f2 之后另有 b9b27a0（证据重绑中间态）与 439bc8f（就绪复核收口），已复核均不在代码快照与 TASKDEF 内 |
| SPEC_SHA256 | 23993a920997f746f3c2fbb14809a311c8465945625226da19dd1a498f59f416（实算一致；旧 6f0bffd4…） |
| TASK_DEFINITIONS_SHA256 | bddf222b5a9949393da1cd1f1cb3f71971baa286bab8eb49fc9349784252d43d（实算一致；TASK-004 定义字段未变，439bc8f 仅动 TASK-004 note） |
| TASK-004 CODE | 0ffddea6cd3543be9f9f5b021a2ebb0c55f3cf7190200d890b3fbbbf6bcd70c9（与 TASK-001/003 同 allowed_paths 同值，实算复核一致；旧 1b8ab15c…，变化仅来自新增测试） |
| 本轮问题 | IR4-02（幂等重放在回收站资料上的读法）以规约澄清落文并用新用例钉住；IR4-04（解析器口径）用新用例钉住；判定：澄清句与实现是否一致、新用例是否真实钉住、服务端源码是否零改动、重绑证据是否真实。 |
| 命令与输出 | 全文见 [evidence/task-004-review-3.log](../evidence/task-004-review-3.log)（与 TASK-003 第四轮、TASK-001 第十一轮共用） |
| 结论 | **verdict: ready**（0 阻断；上轮 5 条：IR4-01/03、IR4T-01 resolved 维持，IR4-02、IR4-04 本轮转 resolved；本轮新增 1 条 info IR4-05，与 TASK-003 IR3-08 / TASK-001 IR11I-01 同源） |

## A. 增量逐文件核对 —— 通过

- `git diff 829e02a ff807f2 --stat` 共 13 文件：**services/api/、apps/android/、tools/、specs/contracts/ 均无 diff（实查为空）**。代码侧仅三个测试文件 + tests/android/README.md（一行归属更新）。
- `tests/integration/slc001.test.mjs`：仅新增 1 个用例（:363 起，+24 行）；`slc002.test.mjs`：仅新增 1 个用例（:574 起，+14 行）；`slc002-review.test.mjs`：仅新增 `purgeDueDocuments` import 与 1 个用例（:987 起，+68 行）。**无任何既有断言改动**——没有顺手改弱既有断言。harness.mjs、package.json 不在 diff 中。
- b9b27a0 与 439bc8f（`git show --stat`）：只动 evidence/、reviews/、specs/tasks.json（note 字段）、docs/device-emulator-runbook.md、tests/android/README.md、changes/008——不触 services/api 与 tests/integration；HEAD 上复算三摘要仍与任务书一致。
- 服务端源码零改动属实；`npm run build` 后 `git diff --exit-code src/http/contract.generated.json` 无输出——生成物逐字节未变（声明 4 独立复现，source 4053883bcf0c… 不变，openapi.json 未改）。

## B. 规约澄清与实现的一致性（IR4-02 主体）—— 一致，一个措辞级备查项

切片 002「观察值与版本」新增句：带幂等键的写入（含 requestRecognition、confirmObservations、dismissObservation、createObservation、confirmDuplicate）同键重放只先验证资格与幂等记录仍在，记录未被清除即回放原响应，不因资料之后进入回收站而改判；对象被清除时其键记录一并清除，之后同键 404；明文例外只有 completeUpload（资料已删除或已清除按 404）。

十个带幂等键写入逐一核对（all 均为 `requireMembership → claimIdempotency →（重放则回放原响应）`，claimIdempotency 位于 review.ts :64/:94/:136/:173/:247、documents.ts :447、routes.ts :61/:84、documents.ts :73）：

| 操作 | 重放分支 | 回收站重放 | 清除后同键 404 |
|---|---|---|---|
| requestRecognition（:64） | 重放前 `getVisibleDocument`（含回收站、只排已清除）非空校验 | ✔ 回放 201 | ✔ 墓碑 404 + 对象检查双保险 |
| confirmObservations（:94） | 同上 | ✔ 回放 200（契约未声明重放头） | ✔ 同上 |
| createObservation（:136） | 同上 | ✔ 回放 201 | ✔ 同上 |
| dismissObservation（:173） | `getVisibleObservation`（观察值随资料级联，清除前仍在） | ✔ 回放 200 | ✔ 墓碑 404 |
| confirmDuplicate（:247） | 对主、重复两份各做 `getVisibleDocument` | ✔ 回放 201 | ✔ 墓碑 404 |
| restoreDocument（documents.ts :447） | `getVisibleDocument(claim.body.id)`（含回收站）——与 CHG-007 既有规则逐字一致 | ✔（本操作语义即在回收站内） | ✔ 墓碑 404 |
| createFamily（routes.ts :61） | 重放前重验所建家庭资格 | 不适用（家庭无删除） | 不适用 |
| createPatient（routes.ts :84） | 资格先于占键，重放直接回 | 不适用 | 不适用 |
| createUploadSession（documents.ts :73） | 资格先于占键，重放直接回 | 不适用 | 会话键路径见 IR4-05（硬删非墓碑，契约明文，同键之后为新会话而非 404） |
| completeUpload（不用幂等键） | replaySaved 要求 `d.status === 'active'`，已删除/已清除 → 404 | 404（明文例外属实） | 404 |

- 墓碑与清除路径：`claimIdempotency`（repository.ts :130）对 `status='tombstone'` 抛 404；`purge.ts` 清资料时把 `resource_type='document'` 的链接键墓碑化（只留键与指纹，不保留载荷）并删 `resource_idempotency` 行——与 `x-idempotency.deletion`（「墓碑只留键与请求指纹、不保留响应载荷；清除后同键请求按资源不存在 404 处理，不得重新创建」）逐字一致，与新澄清句一致。`authorizationBeforeReplay: true` 与所有分支先鉴权/验资格一致。
- `Idempotency-Replayed` 头：openapi.json 逐操作核对，仅 201 类响应声明（families、patients、upload-sessions、recognition-requests、observations、duplicates 的 201）；200 类（confirmations、dismissals）未声明——实现 200 重放走 `reply.status(200).send(body)` 不带该头，与新用例的条件断言（`original.headers[...] === undefined ? undefined : 'true'`）一致，无矛盾。
- **IR4-05（新，info 非阻断）**：新句「对象被清除时其键记录一并清除，之后同键 404」用「对象」指代资料；若广读覆盖全部带幂等键写入，则 upload-session 级键不满足——`purgeExpiredUploadSessions` 对过期 30 天的未保存会话**硬删**键记录（非墓碑），之后同键是全新会话（201）而非 404。这不是实现缺陷：`x-idempotency.deletion` 明文区分资料级（墓碑/404）与会话级（清除），且 slc002:717 既有用例（本批之前就有）钉住「同键再来是全新会话（不是重放）」。句子的枚举（五个文档级操作）、上下文（回收站）与例外措辞（「资料已删除或已清除」）都指文档域，按上下文读无矛盾；建议下次触碰规约时把「对象」收紧为「资料」或补一句会话例外，消除广读歧义。

## C. 测试审查与变异验证 —— 三条新用例名实相符，变异证明钉住

新用例（slc002-review :987–1053）逐断言核对：替身 PDF（≥2 条观察值）→ a、b 两份同摘要资料 → 五类带幂等键写入各留一条成功记录（requestRecognition 201、confirmObservations 200、dismissObservation 200、createObservation 201、confirmDuplicate 201）→ 软删除主资料（expectedVersion=va+1，关联解除）→ 新键 requestRecognition 404 → 同键重放：201 类断言状态码 + `Idempotency-Replayed: true` + 响应体 deep-equal；200 类断言状态码 + 响应体相等（头按契约条件断言为无）→ 六表快照 deep-equal（重放无新写入）→ `purge_at` 置过期 + `purgeDueDocuments`（documents=1）→ 五键一律 404、无重放头、`docRow(a)` 无、`obsRows(a)` 空、同摘要的 b 详情仍 200。

变异验证（/tmp/fh-rev-r9 副本，控制组三条用例全绿）：

| 组 | 改动 | 预期 | 实际 |
|---|---|---|---|
| MUT-3 | confirmObservations 的 lockActiveDocument 挪到 claimIdempotency 之前（重放分支跳过对象检查） | 「重放」段红 | ✔ 红：`confirmObservations 重放状态码 … → 404`（actual 404 / expected 200） |
| MUT-4a | purge.ts 删墓碑化语句 | 「清除后同键 404」段红 | ✘ 仍绿（exit 0）——五个重放分支各自的对象存在性检查独立兜底 404，「之后同键 404」由双保险实现，仅去墓碑不可观察。如实记录：这是稳健性正向结果，非用例缺陷 |
| MUT-4b | MUT-4a + requestRecognition 重放分支去掉对象检查（复合失败模式「键未失效且重放不核对象」） | 「清除后同键 404」段红 | ✔ 红：`requestRecognition 清除后同键须 404 … → 201`（actual 201 / expected 404） |

- 200 类佐证充分性（静态论证 + 用例结构）：若实现把重放误做成「重新执行」，confirmObservations 在回收站资料上会撞 `lockActiveDocument` → 404；dismissObservation 撞同一锁 → 404；即便资料在档，观察值版本已前进（首例确认后 version=2，载荷 expectedVersion=1）→ 409 observation conflict。404/409 都 ≠ 断言的 200 → 变红，两种漏网情况均被排除。
- 六表快照足以证明「无新写入」：重新执行的任何路径必然 +1 任务行（requestRecognition）、+1 观察值行并 +版本（createObservation）或版本前进，快照 deep-equal 均会红。
- `findPdf(x => x.observations.length >= 2, 'IR402')` 稳健：uniquePdf 每次尝试插入唯一标记（sha256 各异），谓词只约束替身输出形状；用例语义不依赖选中哪份 PDF。a、b 共用同一 f 对象（同字节）正是「同摘要另一份资料详情仍 200」与清除时孤儿原件保留逻辑的前提，构造与断言自洽。

## D. 回归与逐用例比对 —— 一致

`/tmp/fh-clean` @ ff807f2：build exit 0、生成物逐字节未变、契约 4/4、集成 43/43（INTEGRATION_EXIT=0，53s 量级）；43 个用例标题与 `evidence/task-001-integration.log`（=task-003/004 同文件）diff 为空；逐文件复核 slc001 15 + slc002 12 + slc002-review 16 = 43。三条新用例具名通过。

## E. 证据核对 —— 通过

六份重绑 JSON（b9b27a0）十一字段齐全：spec_digest=23993a92…、code_digest=0ffddea6…（与复算一致）；exit_code=0；timestamp=2026-12-05T00:40:02+08:00 = 六份 .log mtime（同刻，同一次运行）；output_path 存在；cases 前缀匹配日志标题（task-004 integration 10 项 missing=0）；environment（本机 1 CPU + Node v24.22.3 + embedded-postgres，干净检出 /tmp/fh-clean @ ff807f2）与日志内证（pg_ctl 路径、build source 4053883bcf0c…）互证，无「本机/干净检出」冒充；note 尾段（五类写入回收站重放、六表快照、清除后 404、slc002-review 16/16、合计 43/43、服务端源码零改动）逐项属实。当前门禁 13 FAIL 与 unittest 36 项中 test_baseline 1 失败均为换绑前的预期中间态（旧记录 task-004-review-2 等绑旧摘要 6f0bffd4…/1b8ab15c…，如实），不计 finding。

## F. 累计 findings（本轮状态）

| id | severity | blocking | status | title | detail | recommendation | review_rounds |
|---|---|---|---|---|---|---|---|
| IR4-01 | low | 否 | resolved（维持） | services/api/README.md 未随实现提交更新 | b9d57e4 已同步；本轮 services/api 零改动，复核 README 段落仍与实现一致 | 无 | 1,2,3 |
| IR4-02 | info | 否 | **resolved（本轮核实）** | 操作 11–14 幂等重放在回收站资料上回放原响应、记录清除后 404；规约未明文 | CHG-008 将读法明文化进切片 002（本轮 B 节逐操作核对一致，completeUpload 例外未被扩大）；slc002-review 新用例钉住「五类写入回收站重放 + 无新写入 + 清除后 404」；MUT-3、MUT-4b 双变异变红（MUT-4a 仍绿系双保险，已如实记录） | 无 | 1,2,3 |
| IR4-03 | info | 否 | resolved（维持） | review.ts 头注释与代码位序不一致 | 注释在位且与代码一致（claimIdempotency :64/:94/:136/:173/:247 先于锁定 :70/:100/:142/:182/:256）；本轮零改动 | 无 | 1,2,3 |
| IR4T-01 | low | 否 | resolved（维持） | INV-007 解除关联无用例钉住 | 用例与双变异（上轮）在位；本轮复跑通过（其断言未被本轮改动触碰） | 无 | 1,2,3 |
| IR4-04 | info | 否 | **resolved（本轮核实）** | 解析器统一改变操作 1–10 对契约外输入的角落行为 | 两个角落均已钉住：text/plain 等非 JSON Content-Type 的合法 JSON 体按 JSON 解析（slc001 新用例，MUT-1 红于 422 body invalid、MUT-2 红于空体 422≠400）与 DELETE + application/json 空体照常受理（slc002 新用例，MUT-1b 红于 DELETE 400≠200）；与 app.ts 注释声明的意图一致，契约合规客户端行为零变化（复跑 43/43） | 无 | 2,3 |
| IR4-05（新） | info | 否 | open（备查） | 切片 002 新澄清句「对象被清除时…之后同键 404」的「对象」广读覆盖会话级键时与既有钉住行为有措辞张力 | 会话键路径为硬删非墓碑（x-idempotency.deletion 明文），同键之后为新会话（slc002:717 既有用例）；实现与契约一致，无代码问题；与 IR3-08 / IR11I-01 同源一件事 | 下次触碰规约时把「对象」收紧为「资料」或补会话例外一句 | 3 |

无阻断项：未发现假 PASS/假证据（43/43 独立复得、六份 JSON 与日志内证互证、生成物逐字节未变独立复现）、未发现规约内部硬矛盾（IR4-05 为措辞级备查，按上下文读自洽）、未发现硬规则违反（审查全程只读仓库，仅新建本报告与共用日志；变异在 /tmp 副本完成，副本已删）。

## 结论

**verdict: TASK-004 = ready**——IR4-02 的规约澄清落文与实现逐操作一致并用新用例钉住（两组有效变异 + 一组如实记录的双保险观察），IR4-04 两个角落均被新用例钉住；服务端源码与生成物零改动属实；重绑证据真实且绑定当前摘要；独立复跑 4/4 + 43/43 与证据逐用例一致。independent_review 层由主代理按 evidence/README 规则新建 task-004-review-4…（绑定 SPEC 23993a92… / CODE 0ffddea6…，引用本报告与共用日志）后，TASK-001/003/004 的 9 条门禁「缺当前代码证据/证据规约快照过期」FAIL 与 baseline-check 的 EV-SPEC-008 应一并清零。
