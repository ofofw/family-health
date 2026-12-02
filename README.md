# 家庭病历管理规约工程

本文件供人阅读项目概览、查找资料和运行检查。AI 的执行入口是 [AGENTS.md](AGENTS.md)，本文件不是 AI 的前置阅读要求。当前交付是规约基线及检查工具，没有 Android 或后端业务实现。

了解产品可查看 [产品边界](specs/product.md)、[执行流程](specs/workflow.md) 和 [首切片](specs/slices/001-family-access.md)。AI 的具体阅读与执行顺序只在 AGENTS.md 中规定。

| 内容 | 唯一权威文件 |
| --- | --- |
| 需求与不变量 ID、来源和状态 | [requirements.json](specs/requirements.json) |
| 决策及待定项 | [decisions.json](specs/decisions.json) |
| 领域边界与状态约束 | [domain.md](specs/domain.md) |
| 验收场景与期望结果 | [acceptance.json](specs/acceptance.json) |
| 切片成熟度及覆盖范围 | [slices.json](specs/slices.json) |
| 首切片 HTTP 契约 | [openapi.json](specs/contracts/openapi.json) |
| 任务与完成证据要求 | [tasks.json](specs/tasks.json) |
| 视觉令牌 | [design-tokens.json](specs/design-tokens.json) |
| 当前审查及遗留事项 | [基线审查](reviews/001-baseline.md) |

操作手册（非规约，仅供人参考）：[TASK-002 设备层模拟器执行手册](docs/device-emulator-runbook.md)——在没有真机的机器上用 Android 模拟器预演设备用例三模式；模拟器预演不替代规约要求的真机验收。

在本目录运行：

```sh
python3 tools/check_specs.py
python3 -m unittest discover -s tools/tests -v
```

检查通过只证明本地规约结构、引用和约定规则一致；不证明需求充分、API已实现、医学摘要正确或真机可用。验收场景均是 specified；没有虚构“已通过”的产品测试。

现有产品原型和旧开发规格保留在工作区 output，作为设计输入和历史证据。发生冲突时先按当前用户意图修订规约，不能把旧原型行为当作新实现的规范。

下一步：TASK-001（首切片服务端实现）进行中；TASK-002 已解锁决策，待 TASK-001 完成后开始。DEC-003（云厂商）、DEC-005（登录方式）、DEC-007（有效期）仍 open，不阻断本地实现与集成测试，但阻断真实部署；不得用测试认证替身证明真实登录已经验收。其他功能先保持边界规约，轮到实现时再细化契约和用例。变更历史见 changes/。

本轮验证：[实际检查输出](evidence/baseline-check.log)与[快照记录](evidence/baseline-check.json)；规约摘要 82fffdbb…、任务定义摘要 1f825e0a…；26 项检查器测试全部通过；首切片规约 ready（CHG-003 两轮独立审查后重绑，见[就绪记录](reviews/001-slice-readiness.json)），TASK-001 进行中、尚无完成证据。工具链事实验证见 [toolchain-001](evidence/toolchain-001.json)。上一版快照的记录已归档为 [baseline-check-002](evidence/baseline-check-002.log)。
