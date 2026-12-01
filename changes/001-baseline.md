# CHG 001 规约基线建立（补记）

变更ID与原因：CHG-001。本记录为**补记**：依据独立审查 IR2-02（见 reviews/001-slice-readiness.json），changes/ 目录以 002 起编且无可追溯的基线由来进行补写。内容依据现存文件、evidence/baseline-check-001.json 与 reviews/001-baseline.md 还原，不是基线建设当时的同步记录。

用户指令或工程依据：用户指令——"这是个纯AI编码的项目，这个项目以规约驱动的编码范式进行，还需要做好规约建设"（RQ-016 来源；DEC-001 用户采纳）。

原行为与新行为：
- 原：仅有 output/ 下的产品原型、开发规格与对抗式审查，无可检查规约，无 AI 执行入口。
- 新：建立规约基线——AGENTS.md、specs/（requirements、decisions、domain、workflow、product、slices、slices/001-family-access、contracts/openapi、acceptance、design-tokens、snapshot-inputs、tasks）、tools/check_specs.py 及 21 项故障注入测试、reviews/001-baseline.md、reviews/001-slice-readiness.json（SLC-001 ready）、templates/change.md、Makefile、README.md。无任何业务实现代码。

影响的RQ、INV、SLC、operationId、AC、TASK：全部 RQ-001~016、INV-001~012、SLC-001~005、AC-001~014/101~106/201~203/301~302/401~402/501、TASK-001/002 均为本记录建立的初始集合。SLC-001 契约 createFamily/createPatient/listPatients/getPatient 达到规约级 ready；其余切片为 outline。

是否改变共享/删除/费用/首版范围及已有授权依据：建立首版范围。共同可见、不设单条私密模式等沿用用户此前确认；有效期、云厂商、服务端语言、登录方式、Android 最低版本保留为 open/proposed 决策，不冒充已采纳。

数据迁移、兼容、异步任务与回退影响：无数据、无实现、无异步任务。回退即删除本目录规约文件。

需要重验或失效的证据：无前置证据。基线检查 EV-SPEC-001（digest 3ae958d1…，2026-12-01T03:09:31Z，21/21 通过）已因 CHG-002 过期并归档为 evidence/baseline-check-001.*。

独立审查结论、遗留问题：独立制度审查 + 独立基线审查发现 3 处门禁缺口（SDD-F01 ready 凭据可借用、SDD-F02 代码快照漏根锁文件与脚本、SDD-F03 前置任务只有文字），由主代理修复并经故障注入测试复验；审查者未在修改后重跑测试。契约起草代理因额度中止，主代理接管；不把中止任务记为成功审查。详见 reviews/001-baseline.md。

当前文件快照及执行证据：evidence/baseline-check-001.json / .log（EV-SPEC-001，spec_digest 3ae958d14081736b1c280fd0ec3d078b922db6934b30d5a36aacd618b9b85ab6）。
