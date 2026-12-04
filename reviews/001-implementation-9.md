# TASK-001 实现独立审查 · 第九轮（增量：CHG-007 规约批次 + IR3-01 修复提交 41dcd39 后的同范围重绑复核）

| 项 | 值 |
|---|---|
| reviewer | claude-sonnet-5-5（T3 委托独立审查代理，独立于实现代理） |
| 日期 | 2026-12-04 |
| HEAD | 74df781（74df781b01fe57460490e31b0a62b2b15fb9c3fb）；被审实现提交 41dcd39；规约批次 bf63966；证据重绑 69f4722；上轮基线 aca7ca3 |
| SPEC_SHA256 | 6f0bffd4bd45d118c1b7da2808f1abaeb2dc5d902c21ece281ed0c59444f8fa7 |
| TASK_DEFINITIONS_SHA256 | 762973e9db471aaf824cef17287613bf82a720cc4e10bba89beb52ee381bf8dd（未变） |
| TASK-001 CODE | fc390c6aca7075bca4cae31ef6fbb0011013d69d64fe88e14342f00fe0914286（与 TASK-003 同范围同值，实算复核一致；上轮 825b7906…） |
| 本轮问题 | CHG-007 规约批次与 IR3-01/IR3T-01/IR3T-03 修复（41dcd39）落在 TASK-001 与 TASK-003 的共同 allowed_paths（services/api/ + tests/integration/）内，TASK-001 的 contract/integration 证据随之重绑；第八轮审查记录（绑 825b7906…）过期。本轮判定：SLC-001 四操作行为是否未变（含 app.ts 共享层改动）、修复断言是否落在 slc001 且不削弱既有用例、重跑是否与重绑证据一致。 |
| 结论 | **VERDICT: TASK-001 = ready**（0 阻断；IR8I-01 resolved；本轮新增 1 info IR9I-01，与 TASK-003 第二轮共享层事项同源） |

命令与输出全文见 [evidence/task-003-review-2.log](../evidence/task-003-review-2.log)（与 TASK-003 第二轮共用同一日志，`## 第 n 步` 分节）。

## 1. 实际执行的命令与关键输出

- **摘要复算**（第 1 步）：三项摘要与上表一致；`--code-digest TASK-001` = `--code-digest TASK-003`（同 allowed_paths 子集）。
- **SLC-001 范围 diff**（`aca7ca3..41dcd39` 限定 services/api + tests/integration，第 7 步）：
  - `http/app.ts`（+43/-8）：唯一实质改动是 (a) 把 onRequest 钩子里的鉴权与必备响应头抽取为 `authenticate()`（逻辑逐行原样迁移，onRequest 调用之——对 SLC-001 常规请求是恒等重构）；(b) 新增 `onFrameworkError` + Fastify 构造选项 `frameworkErrors`——只在路由层错误（畸形 URL FST_ERR_BAD_URL、路径参数超长 FST_ERR_PARAM_TOO_LONG）时触发，这类请求此前走 Fastify 默认路径（IR8I-01 的原生 400），对既有合法请求域零影响；SLC-001 四操作本身（routes.ts）零改动。
  - `slc001.test.mjs`：纯新增 17 行（AC-010 末尾三条框架错误断言，直接 `h.app.inject` + 显式 `validateResponse`），无既有断言删改。
  - `contract.generated.json`：纯描述变化（sourceSha256 + 4 处 UploadSession.status description）；`npm run build` 于 /tmp/fh-clean @ 41dcd39 逐字节可复现（第 2 步，`git diff --exit-code` exit 0）；Error schema、四操作形状与响应头声明未变——SLC-001 的 Ajv 校验输出恒等。
- **重跑**（第 3 步）：/tmp/fh-clean @ 41dcd39 `npm run build && npm test` exit 0 → 契约 4/4 + 集成 25/25（slc001 14 + slc002 11）；标题与重绑证据日志逐条一致（第 4 步）。
- **变异验证**（第 5 步，副本 /tmp/fh-rev-mut，控制组先复绿）：MUT-1 删 `frameworkErrors` 行 → AC-010 红；MUT-3 把 onFrameworkError 的 401 分支硬改 400 → AC-010 红（expected 401 / actual 400）——即新增断言真正钉住「未认证 401 优先」语义，非摆设；MUT-2（documents.ts:72，SLC-002 面）见 TASK-003 报告。
- **证据核对**（第 8 步）：task-001-contract.json / task-001-integration.json 十一字段齐全，绑定 SPEC 6f0bffd4… / CODE fc390c6a…（实算一致）；exit_code=0、timestamp=日志 mtime（16:57:39+08:00）、cases=AC-009/010（contract，语义标注）与 AC-001~014（integration，= tasks.json）；与 task-003 同层日志 md5 相同（同一次干净检出运行 /tmp/fh-clean @ 41dcd39 的诚实合并重绑，environment 栏如实写明重绑原因）；日志内证（pg 从 /tmp/fh-clean 启动、contract 行 source 4053883bcf0c…）与声明一致。
- **门禁**（第 6 步）：9 条 FAIL 全部源于审查层证据仍绑旧摘要（task-001-review-8.json = f0a03e04…/825b7906…）——等待本报告的诚实中间态；contract/integration 层已新鲜。本报告出具并挂 review-9 后 TASK-001 的 FAIL 应清零。unittest 35/36（唯一失败 test_baseline 夹具同因）。

## 2. 逐项结论

1. **SLC-001 行为未变**：成立。共享层改动仅有 authenticate 恒等重构与框架错误新路径（只影响非法请求）；routes.ts/cursor.ts/errors.ts 契约面零改动；slc001 14/14 具名通过；AC-010 新增断言只加严（先验证 401 优先、契约体、必备头、不回显），不放松任何既有期望。
2. **假 PASS/假证据检查**：通过。重绑证据声称 4/4 + 25/25，本审查员独立复得同数同名；「同一次运行」声明与两对日志 md5 相同互证；干净检出声明与日志内 pg 路径、本机 1 CPU/Node v24.22.3 相符。
3. **规约澄清对 SLC-001 的影响**：bf63966 的去状态化措辞与版本号 0.2.1 不改任何 SLC-001 schema/操作；spec_digest 变化即重绑，流程正确。
4. **AC 状态**：AC-001~014 仍为 specified，未冒充 verified；身份仍为测试夹具（DEC-005 未决）。
5. **审查记录时效**：review-8 绑旧摘要按「修复后即过期、仅作追溯」处理正确；tasks.json note 如实写明「第九轮待出」，无冒充。

## 3. Findings

| ID | severity | blocking | status | title | detail | recommendation |
|---|---|---|---|---|---|---|
| IR9I-01 | info | 否 | open | 共享层本轮事项与 TASK-003 第二轮同源 | app.ts 与 tests/integration 属两任务共同范围：框架错误日志含攻击者路径文本（IR3-05）、重绑证据 environment 字段替换残留（IR3-06）、AC-010 直连注入块未覆盖 requestId↔头相等与头长度上界（IR3T-04）在 TASK-001 范围同样成立，均为 info 非阻断，随同一修复处理，不另立修复路径。 | 见 TASK-003 第二轮对应条目的建议。 |

IR8I-01（畸形 URL 绕过统一错误处理，info）= IR3-01：**resolved**（41dcd39 frameworkErrors 修复 + AC-010 三条断言；变异 MUT-1/MUT-3 证明钉住）。

第二轮以来的 open 非阻断项维持不变：IR2-02（缓存键无回归断言，固有限制）、IR4-04 与 IR5-04（范围外/排除面不作废，有意边界）、IR7I-03（生成器 deref 丢弃 $ref 同级键，接受为既有语义）。本轮不新增同族项。

## 4. Limitations

- 本轮为增量复核：只深审 aca7ca3→41dcd39 的 diff 与 SLC-001 行为等价性；SLC-002 面的完整审查见 reviews/003-implementation.md（第一轮）与本轮 003-implementation-2.md。
- 重绑证据的运行环境（干净检出 /tmp/fh-clean @ 41dcd39）由证据 JSON/日志自述 + 本机独立重跑一致性佐证；本审查员复用了 /tmp/fh-clean 干净克隆（审查开始时 HEAD=41dcd39、git status 干净，逐项核实）。
- 门禁 9 条 FAIL 在本审查时点真实存在，失败源是等待本报告的收口动作而非实现/契约/测试；收口未完成则下一轮以门禁输出为准重新评估。

## 5. 结论

SLC-001 四操作在 41dcd39 中行为未变（authenticate 恒等重构、框架错误新路径只影响非法请求、生成物纯描述变化且逐字节可复现），slc001 14/14 具名通过，AC-010 新增断言被两组变异证明有效；重绑后的 contract/integration 证据与独立重跑一致且绑定当前摘要。**VERDICT: TASK-001 = ready**；收口需新建 evidence/task-001-review-9.json（绑定 SPEC 6f0bffd4… / CODE fc390c6a…，引用本报告与 evidence/task-003-review-2.log）并更新 specs/tasks.json 的 evidence 列表与 note，届时 TASK-001 的门禁 FAIL 应清零。
