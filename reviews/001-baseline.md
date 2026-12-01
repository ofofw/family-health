# 规约基线审查

结论：SLC-001 达到规约级 ready；业务任务仍 blocked，验收场景均 specified。其他切片只有边界规约，尚不能直接按详细任务实现。

独立制度审查检查了需求来源、先验收后实现、测试自证、任务范围、变更传播、证据分层和跨轮恢复。独立基线审查读取了本项目文件，首切片4个操作与AC-001至AC-014未发现明确行为冲突，但发现3处门禁缺口。

| 发现 | 修正 | 复验 |
| --- | --- | --- |
| ready凭据可带未关闭阻断项或借用别的切片 | 检查切片、范围、当前hash、发现清单和阻断项，限制路径 | open_blocker_with_correct_hash、borrowed_review |
| 代码快照漏根锁文件和执行脚本 | 版本化 snapshot-inputs.json 覆盖源码、测试、构建与执行脚本，检查器也进入规约hash | root_lock_and_script_change_code_hash、check_tool_change_spec_hash |
| 前置任务只有文字 | depends_on校验引用、环和完成状态，前置完成还要通过自身证据检查 | task_dependency_blocks_start、dependency_cycle |

3项修正由主代理完成，并通过检查器故障注入测试复验。独立代理没有在修改后再次运行测试；这不是产品安全测试或人工验收。

契约起草代理在写入openapi.json后因额度限制中止，主代理读取并接管。后续独立基线审查由另一代理完成，不将中止任务当成成功审查。

检查范围是结构、引用、映射、契约示例和证据一致性；不能证明需求充分或运行实现正确。实际产品代码、云、多账号集成、真机均未实现或验证。技术待定项见decisions.json；后续切片按需细化。

## CHG-002 入口调整复审（2026-12-01）

结论：SLC-001 维持 ready，就绪记录由 3ae958d1… 重绑至 cd98fcbd…。重绑后 check_specs PASS、21/21 自测通过（evidence/baseline-check.log）。业务任务仍 blocked。

独立只读审查 claude-sonnet-5-5 (Claude Code)，verdict rebind_ready。首次委托 codex/gpt-6.2-sol 因供应商额度未执行，不计为审查。审查者无实现者对话历史，依据文件全文、快照输入 mtime 取证与 check_specs 门禁逻辑判断；项目无 git 历史，无法 diff CHG-002 前后文本。

| 发现 | 级别 | 处置 |
| --- | --- | --- |
| IR2-01 AGENTS.md"本次只允许规约建设"按时间而非条件限定，DEC-004 采纳后会与任务状态冲突 | 非阻断 | open，随下一次 specs/AGENTS 变更一并修订 |
| IR2-02 changes/ 缺 CHG-001 | 非阻断 | 已补 changes/001-baseline.md（标注补记） |
| IR2-03 "近期变更记录"无边界 | 非阻断 | open，与 IR2-01 同批 |
| IR2-04 README"21 项通过、ready"在重绑前不实 | 非阻断 | 已按真实输出更新 |
| IR2-05 审查中 CHG-002 被补写，digest 未漂移 | 程序性 | 已关闭 |

审查者未重新评审基线审查本身的语义质量，未做完整 OpenAPI 标准校验，未执行重绑；"重绑后门禁通过"的推断由主代理实际运行证实。
