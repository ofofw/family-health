# 家庭病历管理规约工程

本文件供人阅读项目概览、查找资料和运行检查。AI 的执行入口是 [AGENTS.md](AGENTS.md)，本文件不是 AI 的前置阅读要求。当前状态：SLC-001（家庭与患者）、SLC-002（收纳、识别与核对）的服务端与 Android 客户端均已实现并有三层证据，Android 三个任务（TASK-002/005/006）已按 DEC-022 的门槛完成；设备验收（TASK-007 / AC-403、TASK-008 / AC-404）已在用户 VPS 的 Android 10 模拟器上以 normal 模式通过并完成独立审查（CHG-009，DEC-023~025）。SLC-006（查档搜索、指标趋势与各自关注）规约已细化（CHG-010，DEC-026/027），服务端 TASK-009/010 已实现并有三层证据，Android 客户端 TASK-011 与模拟器验收 TASK-012 尚未开始。

了解产品可查看 [产品边界](specs/product.md)、[执行流程](specs/workflow.md)、[首切片](specs/slices/001-family-access.md) 和 [第二切片](specs/slices/002-intake-recognition-review.md)。AI 的具体阅读与执行顺序只在 AGENTS.md 中规定。

| 内容 | 唯一权威文件 |
| --- | --- |
| 需求与不变量 ID、来源和状态 | [requirements.json](specs/requirements.json) |
| 决策及待定项 | [decisions.json](specs/decisions.json) |
| 领域边界与状态约束 | [domain.md](specs/domain.md) |
| 验收场景与期望结果 | [acceptance.json](specs/acceptance.json) |
| 切片成熟度及覆盖范围 | [slices.json](specs/slices.json) |
| 服务 HTTP 契约（SLC-001 + SLC-002 + SLC-006 + SLC-007） | [openapi.json](specs/contracts/openapi.json) |
| 任务与完成证据要求 | [tasks.json](specs/tasks.json) |
| 视觉令牌 | [design-tokens.json](specs/design-tokens.json) |
| 当前审查及遗留事项 | [基线审查](reviews/001-baseline.md) |

操作手册（非规约，仅供人参考）：[Android 设备层模拟器执行手册](docs/device-emulator-runbook.md)——在用户自己的 VPS（与构建服务器同一台机器）上用已装好的 Android 10 模拟器（AVD fh-api29）以 normal 模式运行设备用例，步骤、退出码与带回清单都在里面。按 DEC-011：模拟器证据只支撑 AC-403/404/405/406（模拟器、normal 模式），AC-401（真机）留给发布前验收，二者不互相冒充。

在本目录运行：

```sh
python3 tools/check_specs.py
python3 -m unittest discover -s tools/tests -v
```

检查通过只证明本地规约结构、引用和约定规则一致；不证明需求充分、API已实现、医学摘要正确或真机可用。验收场景均是 specified；没有虚构“已通过”的产品测试。

服务端：`cd services/api && npm ci && npm test`（契约 + 集成，需先在 tests/integration 执行 npm ci）；Android：`tests/android/run-integration.mjs` / `run-device.mjs`（需 JDK 17 与 Android SDK，命令与环境见 tasks.json 与 evidence/）。

现有产品原型和旧开发规格保留在工作区 output，作为设计输入和历史证据。发生冲突时先按当前用户意图修订规约，不能把旧原型行为当作新实现的规范。

服务端 SLC-001/SLC-002/SLC-006 的全部 26 个操作已由 TASK-001/003/004/009/010 实现并各有三层证据（夹具身份、本地目录存储、替身识别：不代表真实登录、真实 OCR 识别质量或真机）。CHG-011（账号登录与直接进入，SLC-007，TASK-013~015）规约已落、尚未实现：它把登录方式从未决的夹具改为手机号 + 密码，实现完成后上述 12 个任务的证据按原口径重取，本段届时更新；当前规约检查会列出这些过期项。Android 侧 TASK-002（SLC-001 客户端首切片）、TASK-005（批量收纳）、TASK-006（疑点核对）已按 DEC-022 的门槛（integration + independent_review）完成，三任务证据绑在同一代码摘要；设备运行六例全部通过，见 [TASK-007/008 验收报告](reviews/007-008-device.md)。DEC-003 已定为腾讯云；DEC-007（有效期）仍 open，不阻断本地实现与集成测试，但阻断真实部署；登录方式已由 DEC-029 定为手机号 + 密码（取代 DEC-005，待 CHG-011 实现）；不得用测试认证替身证明真实登录已经验收。查档搜索、指标趋势与各自关注的服务端已实现（夹具身份、可编排识别端口：同样不代表真实登录或真实 OCR 识别质量），Android 客户端与设备验收未做，契约、用例与任务见 [SLC-006](specs/slices/006-search-and-trends.md)。其他功能先保持边界规约，轮到实现时再细化契约和用例。变更历史见 changes/。

最近一次规约检查记录：[实际检查输出](evidence/baseline-check.log)与[快照记录](evidence/baseline-check.json)；规约摘要与检查器测试数以该记录为准（EV-SPEC-014，SLC-006 服务端收口：TASK-009 / TASK-010 转 done，五份独立审查记录换新，检查结果见所附日志）。工具链事实验证见 [toolchain-002](evidence/toolchain-002.json)。历史快照记录归档为 baseline-check-001~013。
