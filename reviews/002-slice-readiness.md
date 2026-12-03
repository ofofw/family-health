# SLC-002 就绪审查 + SLC-001 重绑复核 + 检查器变更审查（CHG-006）

- 审查员：claude-sonnet-5-5 (Claude Code)，独立规约就绪审查（跨供应商、与实现者无关），只读审查 + 变红实验均在 /tmp 副本上进行
- 日期：2026-12-03
- git HEAD：`74605d7`（CHG-006 规约批次；审查对象为 HEAD 冻结副本，工作区随后出现的 evidence/ 重绑改动见 §6 limitations）
- SPEC_SHA256：`e686b7783db4ab93dc4ff4431a3f5db2e929ea84fb6c286861596b734c8f0e09`（`python3 tools/check_specs.py --digest`，与 changes/006 §当前文件快照 一致）
- TASK_DEFINITIONS_SHA256：`762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd`（`--task-digest`，与 changes/006 一致）
- 审查范围：
  - operations（17，tag=SLC-002）：createUploadSession、getUploadSession、completeUpload、cancelUploadSession、listDocuments、getDocument、getOriginalContent、updateDocument、deleteDocument、restoreDocument、requestRecognition、confirmObservations、dismissObservation、createObservation、listDuplicateSuggestions、confirmDuplicate、removeDuplicate
  - invariants：INV-001、INV-003、INV-004、INV-005、INV-007、INV-008、INV-009
  - 另审：AC-101/102/103/105（补 operations）、AC-107~121（新）、AC-104/106 归属 SLC-006、AC-403/DEC-011 设备口径、DEC-003/011~021、TASK-002 cases 变更与 TASK-003~006、`changes/006-*.md`、`tools/check_specs.py` 与 `specs/snapshot-inputs.json` 的 diff（3da7518 → HEAD）、SLC-001 重绑复核

## 1. 实际执行的命令与结果（关键行原样摘录）

```
$ python3 tools/check_specs.py --digest
e686b7783db4ab93dc4ff4431a3f5db2e929ea84fb6c286861596b734c8f0e09
$ python3 tools/check_specs.py --task-digest
762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd

$ git archive HEAD → /tmp/fh-rev-head（冻结副本）; python3 tools/check_specs.py --root /tmp/fh-rev-head
→ 共 16 行 FAIL，全部为待重绑项（与 changes/006「FAIL 16（全部为待重绑项）」一致）：
  6× TASK-001 证据规约快照过期  6× TASK-001 缺当前代码证据
  2× TASK-002 证据规约快照过期
  1× SLC-001 ready审查缺失或过期  1× SLC-001 任务定义已变化，就绪审查过期

$ python3 -m unittest tools/tests/test_check_specs.py
Ran 36 tests in 34.085s  FAILED (failures=2)
FAIL: test_baseline（期望 validate()==[]，实得 ['SLC-001 ready审查缺失或过期', 'SLC-001 任务定义已变化，就绪审查过期', …证据过期…]）
FAIL: test_task_status_evidence_note_change_keeps_digest_and_review（同因：SLC-001 就绪记录绑旧摘要）
→ 两项红均只因夹具携带真实仓的过期就绪记录/证据（待一次性重绑），非检查器缺陷。

$ cd services/api && npm run test:contract
✔ 生成物新鲜：重新生成与入库文件逐字节一致 …  ✔ 生成物覆盖 openapi 全部操作 …
ℹ tests 4  ℹ pass 4  ℹ fail 0

$ npm run test:integration
✔ AC-011 … ✔ AC-012 … ✔ AC-013 … ✔ AC-014 …
ℹ tests 14  ℹ pass 14  ℹ fail 0
```

脚本比对（HEAD `74605d7` vs 父提交 `3da7518` 的 openapi.json，逐组件 JSON 序列化比较）：

- SLC-001 四操作对象（路径/方法/参数/响应/描述）：`op object identical: True` ×4；
- SLC-001 引用的全部 16 个组件（FamilyCreate/FamilyCreated/Patient/PatientCreate/PatientPage/Cursor/PageSize/FamilyId/PatientId/IdempotencyKey/BadRequest/IdempotencyConflict/NotFound/Unauthenticated/Unavailable/ValidationFailed）：identical=True ×16；
- 共享 Error schema 的真实增量：`code` 枚举追加 PAYLOAD_TOO_LARGE/VERSION_CONFLICT/STATE_CONFLICT，**另有新增可选属性 `conflict`（$ref VersionConflictDetail，description「仅 VERSION_CONFLICT 时返回」）**；Error.required 不含 conflict，message/requestId/violations 逐字未变，Violation 未变；
- 根键 `x-slice:"SLC-001"` → `x-slices:["SLC-001","SLC-002"]`；`x-idempotency` 仅追加 `deletion` 键，scope/replay/retention 逐字未变；
- 数量核对：+14 路径、+17 操作（全部有 AC operations 映射，无遗漏）、schema 9→42（+33）、parameters 17（+12）、responses 组件 +4（PayloadTooLarge/StateConflict/VersionConflict/WriteConflict）——与 changes/006 的宣告一致。

变红实验（全部在 /tmp 副本，未触碰仓库）：

```
E1a 旧检查器(3da7518) 跑新契约：
  FAIL: restoreDocument 缺必要响应   FAIL: confirmObservations 缺必要响应   FAIL: dismissObservation 缺必要响应
E1b 新检查器跑同一树：以上 3 条 FAIL 消失（仅剩待重绑项）
E1c 新树上删除 restoreDocument 的 200 → FAIL: restoreDocument 缺 2xx 成功响应（放宽后仍有成功响应硬门）
E2  services/api/notes.md/（目录名命中排除名 notes.md）内置链接 → 旧 code_symlinks=(empty)，新=报出该链接
E3a 旧检查器 tasks.json='not json' + --task-digest → Traceback（JSONDecodeError）exit 1
E3b 新检查器同输入 → FAIL: specs/tasks.json 不可读: … exit 1（无 Traceback）
E3c 新检查器 tasks 追加 {'id':'TASK-009','hidden':'x'} → FAIL: TASK-009 任务对象含未知键 ['hidden'] exit 1
E4  in_progress 的 TASK-002 挂旧 SPEC 证据：旧检查器无任何 TASK-002 行；新检查器 FAIL: TASK-002 证据规约快照过期
```

## 2. SLC-002 verdict：`ready`

理由：17 个操作的路径/方法/状态码与切片文件语义逐条一致；失败语义齐全且自洽（每个操作 401/404/422/503，写操作 409，completeUpload 413）；每条不变量同时有 positive 与 negative 用例且反例可观察；决策权限无越权；任务拆分边界清晰。语义层核对明细：

- **鉴权与 404**：所有操作声明 401 且 FamilyId 参数注明「家庭标识不是授权凭证」；getUploadSession「不存在、他家庭、已清除统一 404，不区分」；AC-118 覆盖跨家庭与撤销资格两向。
- **幂等**：7 个 POST（含 restoreDocument/requestRecognition/confirmObservations/dismissObservation/confirmDuplicate）均带必填 Idempotency-Key，作用域与重放规则沿用根 `x-idempotency`（与 SLC-001 逐字相同，仅追加 deletion）。completeUpload 不用幂等键的理由成立：PUT 内容以声明 sha256 为同一性判据——同字节流重放返回同一资料（Upload-Replayed 响应头 required=true + UploadCompleted.replayed 布尔双通道），不同字节流 409 STATE_CONFLICT，「先到者胜」并发规则已写明。
- **乐观并发**：DELETE 类用 query `expectedVersion`（参数描述显式写明用途），PATCH/POST 类放 body（DocumentPatch/DocumentRestore/ObservationDismissal 必填；confirmObservations 逐项携带；confirmDuplicate 带 expectedVersion+expectedDuplicateVersion 双版本）。位置按方法类二分、无歧义；唯一例外 cancelUploadSession 无版本（状态迁移守卫，见 IR6-04）。
- **409 伞引用自洽**：只可能版本冲突的操作（updateDocument/deleteDocument/removeDuplicate）→ VersionConflict；只可能状态冲突的（cancelUploadSession/completeUpload）→ StateConflict；可能多类 409 的（7 个带幂等键操作）→ WriteConflict（描述覆盖 IDEMPOTENCY_*/VERSION_CONFLICT/STATE_CONFLICT 四码）。VersionConflictDetail 只含 resource/id/expectedVersion/currentVersion，与切片「conflict 详情只含资源、ID 与两个版本号」一致。
- **字段状态机**：set（人工给值→confirmed，记录确认人/时间）、accept（无候选 422）、dismiss（不存值、不入核对队列、识别不再写）、clear（撤回→pending，patient 变待归档）主体清楚；dismissed→set、confirmed→dismiss、clear 后候选是否保留三处前置未完全枚举（IR6-03，非死角：clear 语义含「撤回状态」可回到 pending，无不可达终态）。
- **识别写候选规则三方一致**：requestRecognition 契约描述、切片 §资料与字段、AC-103/110/121 均为同一组规则（只写仍 pending 的字段；先删早期任务的 pending 观察值再写新候选；人工补录与 confirmed/dismissed 不动；资料已删除/已清除丢弃——RecognitionTask.failureReason 枚举含 document_deleted；不改资料 version）；「发起时版本已前进也只补 pending」已写明（AC-103）。
- **批量原子可观察**：ObservationConfirmations minItems=1/maxItems=200、描述「整批原子」；任一项不可见→整批 404、版本不符→整批 409 VERSION_CONFLICT（conflict 指出第一项）、已驳回→整批 409 STATE_CONFLICT；AC-112 以「无任何写入」+读回校验使其可观察。
- **软删除与幂等墓碑一致**：deleteDocument（query expectedVersion，purgeAt=deletedAt+30 天，记录操作人）；删除期间读取统一 404；AC-121 晚到任务不复活；根 `x-idempotency.deletion` 与切片同为 30 天、墓碑只留键与指纹、清除后同键 404 不得重建。
- **重复关联**：候选仅同家庭/active/未折叠/未关联（listDuplicateSuggestions 描述）；未确认不合并（AC-116 negative）；确认后折叠到主资料、观察值只计一次、字段原样保留（AC-115）；一条资料最多一条有效关联→409 STATE_CONFLICT（StateConflict 响应描述明列「资料已参与重复关联」）；removeDuplicate 原样恢复。
- **AC 可观察性**：AC-107~121 每条 given/when/then 均落到具体操作与可读回断言；AC-119/120 明确「设备验收口径按 DEC-011」；AC-104/106 移 SLC-006 且 operations=[]（outline 切片无操作，检查器不要求映射，自洽）。
- **决策权限**：DEC-017/018/019 标 authority=user，依据在 decisions.json（「用户 2026-12-03 按建议采纳」）与 changes/006 §用户指令（提案 B/C/D + 「其他按建议采纳」）可追溯；DEC-003 腾讯云依据已写清（用户已有账号、OCR 已开通且有免费额度、2026-12-03 用户告知），阻断真实部署、不阻断契约与本地集成——落规约合理。DEC-012~016/020/021 属可逆工程选择，不触共同可见/删除语义/费用/首版范围，未越界。密钥规则落实：AGENTS.md 末段「外部服务凭证（如腾讯云 OCR）只经安全输入提供，不进聊天、仓库、规约与日志」+ DEC-003 同句；grep 全规约无任何凭证形态字面量。
- **AC-001~014 仍为 specified 的评价**：合理。acceptance.json note 明确「verified 需相应层次的运行证据」，本批未按 evidence/README 规则逐条声明覆盖就不翻状态，是不冒充的诚实做法；TASK-001 的 integration 证据 cases 已列 AC-001~014，逐条翻 verified 应在重绑收口提交或紧随批次完成（记为待办，不阻断）。
- **TASK 拆分**：TASK-003=操作 1–10（cases AC-101/107/108/113/114/117/118，覆盖其全部操作语义）、TASK-004=操作 11–17（cases AC-102/103/105/109/110/111/112/115/116/121），边界与 slices.json 的操作序一致、无交叠；allowed_paths 合理（服务端两任务同域但 depends_on 串行）；TASK-005/006 cases 与依赖合理，required_evidence 均含 independent_review（TASK-005/006 另含 device，按 DEC-011 口径）。TASK-002 cases=['AC-003','AC-004','AC-005','AC-403'] 与 DEC-011、runbook 2026-12-03 更新（device 证据 cases 必须写 AC-403）一致；AC-401 原文逐字未动。

两处 high 级问题均为**记录准确性**缺陷（changes/006 的两句话与文件不符），不属「假 PASS/假证据（声称的验证不存在）」——其声称的验证（摘要值、测试 4/4+14/14、36 项 2 红、16 FAIL、四操作未变）经独立复跑全部为真；亦不导致无法实现或无法测试，故不阻断，但须在重绑收口提交中一并更正：

| ID | 级别 | blocking | status | 摘要 | evidence | 建议 |
|---|---|---|---|---|---|---|
| IR6-01 | high | false | open | changes/006 §数据迁移称 SLC-001「全部原 schema 逐字节未变…只有共享 Error.code 枚举追加三个值」——实际共享 Error schema 还新增了可选 `conflict` 属性（additionalProperties:false 的 schema 变更）。增量本身加性、非破坏：SLC-001 无任何端点能产生 VERSION_CONFLICT，故其响应集合不变，四操作与 16 个引用组件确逐字未变 | 本审查 §1 脚本比对；specs/contracts/openapi.json components.schemas.Error | 重绑收口提交更正该句措辞（「Error 枚举扩三值 + 新增可选 conflict 属性，SLC-001 响应集合不变」），并把精确增量写入 reviews/001-slice-readiness.json 重绑 history |
| IR6-02 | high | false | open | changes/006 §快照清单称「AGENTS.md 规则 7、workflow.md、evidence/README.md 同步」——evidence/README.md 未被 74605d7 触及（diff 为空），且现存三处过期表述：第 7 行「IR5-01/02/03 排入下一次 tools/ 变更」（本批已做）、第 9 行「IR2-06 待规约侧」（已以 DEC-021 关闭）、第 11 行「.kotlin/local.properties 目前不在代码清单的排除项里…待下次 tools/ 变更补排除项」（本批已补，「目前」已不成立） | git diff 3da7518 HEAD --stat -- evidence/（空）；evidence/README.md:7,9,11 | 收口提交同步 evidence/README.md 三处，或在 changes/006 删除该文件的「同步」声明 |
| IR6-03 | medium | false | open | updateDocument 四动作的前置状态矩阵不完全：dismissed 字段能否直接 set（还是须 clear→pending→set）；confirmed（无候选）字段能否 dismiss；clear 后旧候选是否保留（能否再 accept）未写明。现状可实现（自然读法：set/clear 任意状态可用、accept 需候选、候选随字段保留），但实现者与用例设计可能分叉 | specs/contracts/openapi.json updateDocument 描述与四 FieldInput；specs/slices/002…:17 | 在 updateDocument 描述或切片补一句每动作的合法前置状态与「clear 不清候选」 |
| IR6-04 | low | false | open | 切片 §失败语义「DELETE 类操作用查询参数 expectedVersion」对 cancelUploadSession（DELETE，无 expectedVersion）不成立——其为状态迁移（先到者胜：cancel 与 complete 并发时恰一方 409），设计合理但句子过宽 | specs/slices/002…:37；openapi cancelUploadSession（无 ExpectedVersion 参数） | 措辞收窄为「DELETE 类资源删除操作」，或注明 cancel 例外及先到者胜规则 |
| IR6-05 | low | false | open | completeUpload 重放边界：同会话同字节流重放时若对应资料已软删除/已清除，行为未定义（按描述将「返回同一资料」——一份 404 不可读资料的摘要） | openapi completeUpload 描述 | 补一句：资料已删除/已清除时重放按 404（或 409）处理 |
| IR6-06 | low | false | open | TASK-005 note「依赖 TASK-002（done）与 TASK-003」与 TASK-002 实际 status=in_progress 不符（blocked 状态本身正确，仅括注过期） | specs/tasks.json TASK-005.note | 收口时改为「依赖 TASK-002 完成与 TASK-003」 |
| IR6-07 | info | false | open | TASK-002.note 前部保留 CHG-005 时代结论「AC-401 …由本任务提前执行…SLC-005 复用该证据」，与同 note 末段 CHG-006 口径（AC-403 替换）冲突；note 为时序追加式、末段已声明取代，但顺序阅读会先遇到旧口径。reviews/001-slice-readiness.json IR3-02.resolution 同为旧口径（该记录冻结，重绑 history 说明即可） | specs/tasks.json TASK-002.note 第 2 句 | 在旧句尾加「（已被 2026-12-03 DEC-011 口径取代）」防误读 |
| IR6-08 | info | false | open | DEC-011 标 authority=engineering，但其实质是用户 2026-12-03 对提案 A 的明确选择（changes/006 §用户指令①「A」）。内容不属须用户授权清单（不改变共同可见/删除语义/费用/首版范围），标注不构成越权，仅与 changes/006「用户 2026-12-03 的决定落规约…（DEC-011）」的定性不一致 | specs/decisions.json DEC-011；changes/006 §用户指令或工程依据 | DEC-011 改标 user 或在 decision 文本补「经用户 2026-12-03 选定提案 A」 |

## 3. SLC-001 重绑结论：`rebind_ready`

理由：`reviews/001-slice-readiness.json` 当前绑 `spec_digest=65e2ef64…`、`task_definitions_digest=1f825e0a…`，与当前值不符（检查器两条 SLC-001 FAIL 即源于此）。重绑依据核实：

1. 四个操作（createFamily/createPatient/listPatients/getPatient）的操作对象逐字节相同（路径、方法、参数、全部响应与描述）；
2. 其引用的全部 16 个组件逐字节相同；
3. 共享 Error 的真实增量为「枚举 +3 码、新增可选 conflict 属性」——均为加性：SLC-001 响应不含新增枚举值与 conflict 字段，旧响应仍是新 schema 的合法子集；replay 语义、幂等作用域、Cache-Control/X-Request-Id 头均未变；
4. `x-idempotency` 仅追加 deletion（新切片语义），scope/replay 规则逐字未变；`x-slice`→`x-slices` 为键改名、值扩为两元素，检查器与生成器均按新键工作（契约测试 4/4 含生成物逐字节新鲜，本机 SLC-001 集成 14/14 照常通过）；
5. TASKDEF 摘要变化源于 TASK-002 cases 与四个新任务定义，SLC-001 相关任务定义字段（TASK-001 全部、TASK-002 的 cases/depends_on/allowed_paths 中与 SLC-001 语义相关部分）的语义经核对未弱化（TASK-002 cases 中 AC-401→AC-403 为用户采纳的口径变更，设备验收期望由真机改为模拟器三模式但 AC-401 原文保留给 SLC-005——不属验收期望削弱，是同一设备事实在不同用例间的归属调整，且 DEC-011 有用户选择依据）。

重绑时须同步：在 history 新条目写明上述精确增量（含 conflict 属性，勿沿用 changes/006 的不完整表述）；把 IR5-01/02/03 置为 resolved（见 §4）；IR6-01/02 的更正同一提交完成。

**IR5-01/02/03 关闭判定：均关闭（resolved）。**
- IR5-01：E3b——畸形输入下 `--task-digest` 输出 `FAIL:` 无 Traceback；`--digest` 路径入 try 守卫（自测 test_cli_digest_paths_fail_loudly_on_broken_inputs 覆盖 6 种畸形 ×2 参数 + snapshot-inputs 破坏 + --digest）。
- IR5-02：tasks_shape_errors 使 `--task-digest`/`--code-digest` 在结构非法时 FAIL+exit 1，不再输出过滤摘要；E3c 未知键响亮失败。
- IR5-03：E2——排除名目录（notes.md/）内符号链接旧版漏报、新版报出，检测面与清单面对齐。

## 4. 检查器变更结论（a–f）

- **(a) POST 成功响应 201 → 200/201/202 之一：不构成弱化。** 放宽只针对「必要成功响应」的形态：POST 仍硬性要求成功响应 + 409 + 必填幂等键（E1c 实证删 200 即 FAIL）；非 POST 仍硬性 200；SLC-001 两创建操作仍 201 且新旧检查器皆通过；restoreDocument/confirmObservations/dismissObservation 返回 200（不建新资源）是有意契约设计，语义验收期望全部保留在 AC 层未动。旧检查器会错杀这三个操作（E1a），修正是使门禁与契约设计对齐，不是放水。
- **(b) code_symlinks 不再按排除名/后缀跳过目录（IR5-03）：正确**，检测面与 code_files（只按文件名套排除）对齐；E2 实证旧版漏报、新版报出；无逃逸（清单与告警同面）。
- **(c) tasks_shape_errors + 摘要路径入 FAIL 守卫（IR5-01/02）：正确**，E3a/b/c 实证：畸形输入从 Traceback/静默摘要变为 `FAIL:`+exit 1，与 validate 门禁语义一致；未知键/顶层键校验复用 TASK_KEYS 白名单。
- **(d) in_progress 任务校验证据新鲜度：正确**，E4 实证旧版放行、新版 `FAIL: TASK-002 证据规约快照过期`；对 in_progress 只查过期/借用、不查层完备（「可以缺层」），与 AGENTS.md 规则 7 修订句一致。
- **(e) snapshot-inputs 排除 .kotlin、local.properties：正确**，消除 TASK-002 记录的「编译树 vs 干净树」摘要漂移；自测 test_local_build_products_do_not_change_code_digest 承重（本地产物不变摘要、真实源文件变化变摘要）。注：evidence/README.md 第 11 行的旧表述未同步（IR6-02）。
- **(f) 新增 4 项自测（in_progress 新鲜度、CLI 六种畸形输入、排除名目录内链接、本地产物）＋夹具修正：有效**。当前 36 项中 2 项红（test_baseline、test_task_status_evidence_note_change_keeps_digest_and_review），红因均为夹具携带真实仓过期就绪记录，与 changes/006「34/36（2 项待重绑）」声明一致；重绑后应 36/36。

## 5. Limitations（未做的事）

- 未运行 Gradle/Android、未构建/运行设备层任何验证（本机禁跑）；contract/integration 结果为本机执行，未在构建服务器复核。
- 未实际执行重绑（只读审查）：重绑由主代理在收口提交完成；审查进行中工作区出现了并发重绑改动（evidence/task-001-{contract,integration}.* 于 14:25:30、evidence/task-002-integration.* 于 14:26:38 被重新生成并绑到 e686b778/5ed2d4bb，未提交）——经核实 services/api 无任何测试/脚本写 evidence/（grep 为空），该改动来自主代理的收口准备，与本审查结论无关；本审查全部比对与变红实验基于 `git archive HEAD` 冻结副本，摘要值不受影响。收口提交须包含这些证据文件并把 check_specs 跑至全绿（16→0 FAIL、自测 36/36）。
- 未重审 SLC-001 基线语义质量与完整 OpenAPI/JSON Schema 标准合规（检查器与契约测试均非标准校验器）；未审 SLC-003~006 细化质量（本批只立 SLC-006 outline）。
- 未构造端到端「绕过门禁 + 重过集成测试」利用链；自我认证旁路（IR3-07，固有信任边界）仍在，维持既有缓解（双摘要外比 + 独立审查）。
- IR6-03/05 的两处未定义角落以自然读法可安全实现，本审查未将其升级为规约修订前置条件；实现 TASK-003/004 时若选择其它读法，须先按 templates/change.md 修订规约。

VERDICT: SLC-002=ready SLC-001-REBIND=rebind_ready
