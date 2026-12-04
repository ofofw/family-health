# CHG-007 就绪重绑独立复核（SLC-001 / SLC-002）兼检查器自测夹具修正审查

- 审查角色：独立审查员（claude-sonnet-5-5 via Claude Code），只读审查；变红与模拟实验全部在 `/tmp` 副本进行，未修改任何受跟踪文件。
- 所审 HEAD：`69f4722`（`69f47225b125af4d0cef0465ccd4a389f962addd`，工作区干净）；基线 = `2ee9c22`（CHG-006 收口）。
- 三项摘要（本机实测，与任务书及重绑记录一致）：
  - SPEC = `6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7`（上一批 = `f0a03e04a2a8076d9c808a7d0cb9baaa0355f3abd4ba1a351c31f0f5cdb9bc15`）
  - TASKDEF = `762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd`（未变）
  - CODE TASK-001 = TASK-003 = `fc390c6aca7075bca4cae31ef6fbb0011013d69d64fe88e14342f00fe0914286`；CODE TASK-002 = `2cab66ef7d6970f6bcadce7cc84e56dd69c5814f284f2b712678cf27984b7f5c`（未变）
- 环境：本机 Linux x86_64（1 CPU / 961MB）；Python 3.12.3；Node v24.22.3（`/opt/node-v24.22.3-linux-x64`）；未运行 Gradle。干净克隆 `/tmp/fh-clean` @ `41dcd39`（依赖已装）用于构建与测试复跑；演练副本 `/tmp/fh-red-chg007`、模拟副本 `/tmp/fh-rev-chg007`（均 @ `69f4722`）。

## 逐项核对清单

### 1a. 规约差异范围与 SLC-001 逐字节不变 —— 通过

- `git show --stat bf63966`：仅 7 个文件（openapi.json、contract.generated.json、contracts/README.md、domain.md、slices/002、tools/tests/test_check_specs.py、changes/007），与变更记录声明一致；`git diff 2ee9c22 69f4722 --name-only` 共 26 个文件，规约批内无越界文件。
- openapi.json 原文 diff 仅 4 个 hunk，全部为描述/版本字段：`info.version` 0.2.0→0.2.1、`info.description` 与根 `x-status` 去状态化、`restoreDocument` 描述补重放口径、`UploadSession.status` 描述补 verifying 括注。剥离这 5 处已知变化后新旧文档**深度相等**（含全部 paths/components/x-idempotency/x-slices/security/tags）。
- SLC-001 四操作（createFamily、createPatient、listPatients、getPatient，与 slices.json 一致）：规范化 JSON 逐字节相同；引用组件中唯一变化是 `UploadSession.status.description`（SLC-002 schema），SLC-001 引用的组件全部未动。AC/RQ/INV/operationId 集合未变（acceptance.json、requirements.json 不在批内）。

### 1b. 两处澄清自洽性 —— 通过，无内部硬矛盾

- **verifying 保留态**：domain.md、slices/002 上传段、openapi `UploadSession.status.description` 三处措辞一致（保留态、校验在 completeUpload 同一请求内完成、轮询不保证观察到、客户端不得依赖）。与 completeUpload 描述（流式校验＋同一事务写 saved/failed）与 getUploadSession 轮询用途（等待提交结果）自洽；状态枚举仍含 verifying（保留值），与实现侧 IR3-02（实现从不产生 verifying）的规约化处理一致。AC-107 期望读会话为 saved，不受影响。
- **restoreDocument 重放**：新增口径「资料存在 = 记录未被清除，与在档/回收站状态无关，不因之后的删除或再次恢复而改判」与切片通用规则（002 第 25 行「幂等重放返回原响应、不受版本前进影响」）、`x-idempotency.deletion`（清除时幂等键一并清除，清除后同键请求 404）、切片删除段新增交叉引用句完全咬合；与 AC-114（清除后恢复 404）、AC-117（任意有效成员）、AC-118（重放先过授权）一致。completeUpload 重放「删除或已清除均 404」是上传操作显式声明的更严格例外（切片第 37 行），两者各自声明、互不矛盾。审查结论：澄清后无自相矛盾。

### 1c. 过期状态措辞 —— 通过

- 新措辞统一指向 `specs/slices.json`、`specs/tasks.json`、`evidence/`（三者在仓库真实存在），不再内嵌进度断言，不会随进度过期。
- slices/002 首段 specified→ready 与 slices.json 的 SLC-002 `status: "ready"` 一致；`review` 指针 `reviews/002-slice-readiness.json` 存在。slices/001 首段（CHG-006 起 ready）与 slices.json 一致。

### 1d. 生成物 —— 通过

- 在 `/tmp/fh-clean/services/api` 执行 `npm run build`（gen-contract.mjs + tsc）：重新生成的 `contract.generated.json` 与提交版（69f4722）**逐字节一致**（cmp 通过，git status 无差异）。
- `sourceSha256` = `4053883bcf0c2d0d23384fb4276f9aea2ab745657d06c42cc250ad29b9695fa5` = sha256(openapi.json)，实测一致；证据日志中打印的 `source 4053883bcf0c…` 同值。
- 相对上一批（2ee9c22）生成物 diff 仅 5 对行：`sourceSha256` 更新 + 4 处同一 `UploadSession.status` 描述串（deref 后出现在上传会话相关操作的响应 schema 内）；操作级 description 不入生成物（restoreDocument 描述变化因此不出现），路径/操作/状态码/schema 形状零变化。
- 契约测试 4/4（本机独立复跑，见第 4 项）。

### 1e. JSON 落盘格式 —— 通过

- specs/**、reviews/*.json、evidence/*.json 共 35 份 JSON，逐一与 `json.dumps(indent=2, ensure_ascii=False) + '\n'` 字节 roundtrip 比较，全部合规。

### 2. 检查器夹具修正 —— 修正成立且承重

- `tools/check_specs.py` 本体未改（`git diff 2ee9c22 69f4722 -- tools/` 仅 test_check_specs.py 4 行）。
- 夹具 diff 与声明一致：`tasks[1:]` 由「仅退回 `in_progress`」改为「一律退回 `planned`」，注释同步更新。
- `python3 -m unittest discover -s tools/tests -v`：36 用例，35 通过，唯一失败 `test_baseline`，其断言失败列表与本机直跑 `tools/check_specs.py` 的 9 条完全相同（TASK-001/003 证据规约快照过期＋缺当前代码证据、TASK-002 规约快照过期）。归因：三份旧实现审查记录（task-001-review-8、task-003-review、task-002-review-6）绑旧 SPEC/CODE 摘要——仓库处于变更记录声明的中间态（待实现审查换新），不是夹具问题。
- **变红演练（均在 /tmp 副本）**：
  - Drill A（回退夹具到旧行为，绿色基线 = 已模拟重绑的 fh-rev-chg007）：`test_task_status_evidence_note_change_keeps_digest_and_review` 变红，失败列表为 `SLC-001/002 ready审查缺失或过期`、`TASK-003 前置任务未完成` 等——证明夹具修复真实承重（旧行为在存在 done 任务时恒红）。
  - Drill B（新夹具＋在 change lambda 内混入 tasks[0] title 改动这一「只改 note 之外」的越界变更）：用例变红于 `task_definitions_digest` 断言（`e7b0faf8… ≠ 762973e9…`）——证明修正后的用例仍能拦截摘要级越界变更。
  - 附带：在未模拟重绑的 HEAD 状态上做 Drill A 也变红，但归因混入门禁 9 条，故以绿色基线版（Drill A'）为准。

### 3. 就绪记录重绑 —— 陈述与事实一致

- `reviews/001-slice-readiness.json` 与 `reviews/002-slice-readiness.json` 顶层 `spec_digest` 均已指向新 SPEC `6f0bffd4…`（002 的 `task_definitions_digest` 同步核对为 `762973e9…`）。
- 两份记录各自追加的 CHG-007 `rebind` history 条目逐句核对：
  - 001 条目声称的变更范围（UploadSession.status/restoreDocument 描述、info.version、info.description/x-status、README、002 首段、tools 仅夹具）与 1a 实测一致；TASKDEF 不变属实；「SLC-001 契约 4/4、集成 14/14（同一次运行共 25/25）」与日志一致（slc001 14 项在 25 项总运行内，两份集成日志逐字节相同）。
  - 002 条目声称的澄清落点（UploadSession.status、restoreDocument、切片上传段与删除段、domain.md）与 1b 实测一致；「SLC-002 集成 11/11（含新增 AC-108 重放 404 断言）」与日志一致（slc002 11 项；IR3T-01 断言在 slc002.test.mjs:331 实际存在）；「切片首段 specified→ready」属实。
  - 两条目 timestamp 均为 `2026-12-04T16:57:39+08:00`，与证据文件 mtime 同刻；reviewer 字段如实标注「主代理重绑、独立复核结论见下一条」（即本报告）。
- 结论：SLC-001 与 SLC-002 在新摘要下的就绪重绑**成立**。

### 4. 证据真伪 —— 全部对上，并独立复跑一致

- `task-001-contract.log`：4/4、0 跳过、`source 4053883bcf0c…`；`task-003-contract.log` 与之逐字节相同（同一次运行）。本机在 /tmp/fh-clean 独立复跑 `npm run build && npm run test:contract`：4/4、exit 0，构建行输出与证据日志逐字相同。
- `task-001-integration.log` 与 `task-003-integration.log` **逐字节相同**（同一次运行）：slc001 14 项（AC-001~014）+ slc002 11 项 = tests 25 / pass 25 / fail 0 / skipped 0。本机独立复跑 `npm run test:integration`：25/25、0 跳过、exit 0（duration 18.6s vs 证据 18.5s）。新增断言实际在测试源码中（slc001.test.mjs:347 路由层错误 401/400；slc002.test.mjs:331 删除/清除后重放 404）。
- 五份证据 JSON 的 `spec_digest`/`code_digest` 与实测摘要一致，`exit_code` 均为 0，`output_path` 与实际文件对应；`timestamp`（16:57:39+08:00）与四个本机日志 mtime（16:57:39.288–.299）一致。
- `task-002-integration.log`：明确标注服务器环境（`/home/fhdev/fh-android-work`、4 vCPU、JDK 17/Gradle 8.14.3），未冒充本机；`git: 41dcd39ef32a3d8bd82741b07b02ae0651ca729a（工作区干净）`；单元 36 + 集成 14 + 应用单元 4、失败 0、跳过 0；DB 写入增量 `{"patients":7,"families":1,"memberships":1}` 与期望一致；`RESULT PASS`；日志头部时间 `2026-12-04T08:40:31.360Z`（= 16:40:31+08:00，pg 关闭日志 16:40:52 CST 佐证）与 JSON `timestamp` 完全一致。本机无 Gradle，未复跑（也不允许），以日志与 JSON 交叉核对为准；Android 代码零改动（apps/android、tests/android 不在本批 26 文件清单中），CODE `2cab66ef…` 未变属实。

### 5. 副本模拟重绑 —— 门禁与自测全绿（声明：模拟，非真实重绑）

- 在 `/tmp/fh-rev-chg007`（@69f4722 副本）将三份旧审查记录的 `spec_digest` 改为 `6f0bffd4…`，其中 task-001-review-8 与 task-003-review 的 `code_digest` 另改为 `fc390c6a…`（task-002-review-6 的 `2cab66ef…` 本就未变，仅改 spec）。
- 结果：`python3 tools/check_specs.py` → **PASS**（exit 0）；`python3 -m unittest discover -s tools/tests` → **36/36 OK**（test_baseline 转绿），无其他隐藏失败。
- 该模拟证明：HEAD 的门禁失败**恰好且仅**由三份旧审查记录的过期绑定造成；按变更记录完成真实换新后门禁即恢复。**此为一次性副本实验，真实仓库未动，不构成重绑本身。**

## Findings

| id | severity | blocking | title | 说明 |
|---|---|---|---|---|
| IR7R-01 | medium | 否 | TASK-003 note 含未展开的模板占位符 | `specs/tasks.json` TASK-003 note 的 CHG-007 句为「干净检出 `{IMPL_COMMIT}` 重生成并重绑到 SPEC `{spec[:8]}…` / CODE `{code13[:8]}…`」，占位符未替换（TASK-001 同位置句已正确展开为 41dcd39/6f0bffd4…/fc390c6a…）。信息在证据 JSON 里齐全、TASKDEF 摘要不受影响（note 不入定义摘要），但记录按原文不可读，属重绑提交的记录缺陷。建议随实现审查追加 note 时一并修正。 |
| IR7R-02 | low | 否 | TASK-002 证据 timestamp 是服务器运行时刻而非入库 mtime | JSON `timestamp=2026-12-04T08:40:31.360Z`（服务器日志头部运行时刻）与本地日志文件 mtime（16:57:39+08:00，入库时刻）不同。日志内部（头部时间戳 + pg CST 关闭日志）与 JSON 完全互证，非伪造迹象；仅提示后续复核「timestamp=日志 mtime」的口径对服务器运行证据应理解为「运行完成时刻（服务器钟）」。 |
| IR7R-03 | info | 否 | baseline-check 尚未按 EV-SPEC-007 重跑 | `evidence/baseline-check.json` 与归档 `baseline-check-006.*` 内容/mtime 相同（12-03），CHG-007 版基线检查未出。与变更记录「需要重验或失效的证据」清单的待办状态一致，属已声明中间态。 |
| IR7R-04 | info | 否 | TASK-003 note 以「in_progress：」开头的历史残留 | 基线 2ee9c22 已如此（note 采用追加式），非本批引入；与 IR7R-01 同属 note 卫生问题，可同批清理。 |

无阻断项（无假 PASS、无假证据、无规约内部硬矛盾、无硬规则违反）。

## 遗留与建议

1. 三份旧实现审查记录按计划换新（TASK-001 第九轮、TASK-003 第二轮、TASK-002 第七轮）后，门禁与 `test_baseline` 恢复绿（第 5 项模拟已预演）；换新时顺手修 IR7R-01/04 的 note 文本。
2. EV-SPEC-007 基线检查重跑（IR7R-03）；`changes/007` 的「独立审查结论」「当前文件快照及执行证据」两栏待填。
3. 本报告的复核结论（SLC-001/002 rebind_ready）由主代理按既往格式追加为两份就绪记录的新 history 条目并同步顶层 verdict 字段；本审查员只读，未代写。

## 结论

- **SLC-001：ready 维持，重绑成立（rebind_ready）**——四个操作与引用组件逐字节未变、TASKDEF 未变、契约 4/4 + 集成 25/25 在干净检出 41dcd39 实测复现、证据摘要/时间戳全对上。
- **SLC-002：ready 维持，重绑成立（rebind_ready）**——两处澄清为消除歧义的描述性修订、内部自洽（1b）、不改变任何形状与期望；slc002 11/11 在同一次运行复现；就绪记录顶层与 history 均已正确绑定新 SPEC。
- 门禁当前 FAIL 为声明的中间态（三份旧实现审查记录待换新），模拟证明换新后即 PASS，不构成对本重绑的阻断。

verdict: rebind_ready

（审查员：独立审查 claude-sonnet-5-5 via Claude Code，2026-12-04；命令与退出码见 `evidence/slc-readiness-review-chg007.log`）
