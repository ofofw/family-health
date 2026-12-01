# CHG 002 明确 AI 执行入口

变更ID与原因：CHG-002。用户指出纯 AI 项目应以 AGENTS.md 为执行入口而非 README；随后要求实际修改，而不是只说明方案。上一轮执行在本地链接检查后因供应商额度中断，本轮续接补完验证。

用户指令或工程依据：用户指令（入口文件）。AGENTS.md 规则 2 允许可逆工程选择由 AI 决定并记录：本轮额外在阅读顺序第 4 步补充 reviews/001-baseline.md 与 changes/ 目录的指向，否则按入口续接的 AI 看不到遗留事项和历史变更。

原行为与新行为：
- 原：README 自称规约入口；AGENTS.md 要求先读 README；workflow.md 另列一套含 README 的顺序。
- 新：AGENTS.md 是唯一 AI 执行入口，阅读顺序直接覆盖任务、决策、需求、领域、流程、产品边界、切片与切片详情、契约、验收、视觉令牌、审查记录（含 001-baseline.md）、证据规则、快照范围、变更模板及 changes/ 目录。README.md 仅面向人。workflow.md 引用 AGENTS.md 顺序而不复制。
- 本轮新增：AGENTS.md 第 4 步补充 [基线审查遗留事项](../reviews/001-baseline.md) 与 changes/ 目录说明。

影响的RQ、INV、SLC、operationId、AC、TASK：RQ-016、INV-012 的执行指引。不涉及 SLC-001 的 createFamily/createPatient/listPatients/getPatient、INV-001/INV-008、openapi.json、AC-001~AC-014、TASK-001/TASK-002 的范围与期望。该"无语义影响"判断由独立审查核实（见下）。

是否改变共享/删除/费用/首版范围及已有授权依据：否。没有改变共同可见、删除语义、外部付费或首版范围；不需要新的用户授权。

数据迁移、兼容、异步任务与回退影响：无数据、无实现、无异步任务。回退方式是恢复 AGENTS.md/README.md/workflow.md 三个文件的内容。

需要重验或失效的证据：AGENTS.md 与 workflow.md 属于规约快照，旧 digest 3ae958d1… 失效；reviews/001-slice-readiness.json 需在独立审查后重绑；evidence/baseline-check.json/.log 需重跑；README.md"本轮验证"段落随最终结果更新。旧记录留档不删除。

独立审查结论、遗留问题：claude-sonnet-5-5 (Claude Code) 独立只读审查，verdict **rebind_ready**，0 阻断、5 项非阻断。入口一致性：AGENTS.md 四步阅读顺序可定位全部 16 项目标，三处单入口表述一致，全项目无残留“README 为 AI 前置”规则，本地链接全部可解析。语义影响：快照 16 个输入中仅 AGENTS.md 与 workflow.md 在基线审查冻结后变化，均为执行指引文本；SLC-001 四操作、INV-001/008、AC-001~014、TASK 阻断决策逐项一致。处置：IR2-02（补 CHG-001）、IR2-04（更新 README）已解决；IR2-05 程序性说明已关闭；**IR2-01**（AGENTS.md“本次只允许规约建设”应改为与任务状态挂钩）、**IR2-03**（“近期变更记录”无边界）登记为 open 非阻断，随下一次 specs/AGENTS 变更（预期为 DEC-004 采纳）一并修订，该变更本身需要新审查。限制：无 git 历史，审查者无法 diff，依赖全量阅读与 mtime 取证；未重新评审基线审查本身的语义质量。

当前文件快照及执行证据：规约快照 cd98fcbdc5bd3b4fb6db97a74c838384763db5ed84c3b6b399e3e8b263da1239（送审冻结值，审查者自行计算一致）。reviews/001-slice-readiness.json 已重绑至该 digest，旧 digest 3ae958d1… 及原审查者保留在 history。实际运行 python3 tools/check_specs.py → PASS（exit 0）；python3 -m unittest discover -s tools/tests → 21/21 OK；记录为 evidence/baseline-check.json（EV-SPEC-002）与 .log。旧证据归档为 evidence/baseline-check-001.*。README.md 不在快照内，其“本轮验证”已按真实输出更新。
