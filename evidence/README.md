# 验证证据

TASK-001（SLC-001 服务端）已产生 contract 与 integration 两层实现证据，见下文；验收场景 status 仍为 specified——集成测试使用夹具身份，不代表真实登录（DEC-005 未决）或真机验收，不把 AC 标为 verified。

task-001-contract.json/.log（EV-TASK-001-CONTRACT，layer=contract）：契约生成物新鲜度、覆盖面、示例可被运行时校验器接受、参数校验边界。task-001-integration.json/.log（EV-TASK-001-INTEGRATION，layer=integration）：AC-001~014 逐条对应的真实 PostgreSQL 集成测试。两者均绑定当前 spec_digest 与 code_digest；代码或规约任一变化即过期，必须重跑重绑。

task-001-review.json/.log 与 reviews/001-implementation.md 是第一轮独立审查（claude-sonnet-5-5，verdict ready，IR1-01~06）；task-001-review-2.* 与 reviews/001-implementation-2.md 是第二轮复审（IR1-01/02/03/05/06 resolved，新增 IR2-01/02）；task-001-review-3.* 与 reviews/001-implementation-3.md 是第三轮复审（核实 IR2-01，新增 IR3-01）；task-001-review-4.* 与 reviews/001-implementation-4.md 是 CHG-004 后第四轮（verdict blocked：IR4I-01 记录声称的 harness 契约驱动改造不存在；已修复）；task-001-review-5.* 与 reviews/001-implementation-5.md 是第五轮复核（verdict ready：IR4I-01/03 resolved，IR4I-02 随 CHG-004 收口）；task-001-review-6.* 与 reviews/001-implementation-6.md 是 CHG-005 后第六轮（verdict ready：契约/实现/测试零改动，证据重绑到新规约）。审查记录同样绑定 spec_digest 与该任务范围的 code_digest，修复后即过期，仅作追溯；当前有效、被 TASK-001 引用的是 task-001-review-6。CHG-004 后 contract/integration 证据按 TASK-001 范围摘要 268fc33a… 重生成，旧版本（全量摘要 1eba3783…、中途值 5357eac6…）见 git 历史。仍 open 的非阻断项：IR2-02（缓存键无回归断言，固有限制）、IR4-04 与同族的 IR5-04（范围外/排除面不作废，有意边界）；IR1-04、IR3-01 已在 CHG-004 解决，IR4-03、IR3-05 已在 CHG-005 解决；规约检查工具的 IR5-01（low）/IR5-02/03（info）排入下一次 tools/ 变更，清单在 specs/tasks.json 的 TASK-001 note 与 reviews/001-slice-readiness.json。

TASK-002（SLC-001 Android 客户端首切片，进行中）已产生 integration 与 independent_review 两层证据，**device 层仍缺**：task-002-integration.json/.log（EV-TASK-002-INTEGRATION，layer=integration）是客户端代码对真实 services/api 的集成验证（单元 36 + 集成 14 + 应用层单元 4），cases 只声明 AC-003/004/005，不代表真机；task-002-review.json/.log 与 reviews/002-implementation{,-2,-3,-4}.md 是四轮独立审查（claude-sonnet-5-5：第 1 轮 blocked，第 2/3/4 轮 ready；当前有效、被 TASK-002 引用的是 task-002-review）。两者均绑定当前 spec_digest 与 TASK-002 范围的 code_digest 1d4d144c…（实现提交 0de702c 加收尾提交至 0156d87）。JVM 排练（Robolectric）报告不入本目录、不作证据；AC-401 与三模式真机运行（normal/large-font/talkback）待 device 层，拿到前 TASK-002 不会 done，AC 状态保持 specified。仍 open 的非阻断项：IR2-05/07/11（接受为边界）、IR2-06（切片边界备注待规约侧）、IR2-18（亮屏/锁屏行为待真机）、IR2-19/20（运行器日志精度，无需改动），清单见 task-002-review.json 的 findings 与 specs/tasks.json 的 TASK-002 note。

将来的证据JSON必须有：id、layer、task、spec_digest、code_digest、cases、command、exit_code、output_path、timestamp、environment。layer取spec_check/contract/integration/device/independent_review。output_path为仓库内实际输出文件；code_digest 绑定该任务 allowed_paths 范围内的代码清单子集（CHG-004 起；此前绑定全量清单），代码清单内出现符号链接时摘要不可信、门禁响亮失败（CHG-005）；未实现时不能提交产品完成证据。code_digest 须在**未跑过构建的干净检出**上复算：被 .gitignore 忽略的本地产物（如 apps/android/.kotlin/、local.properties）目前不在代码清单的排除项里，会让同一提交在「编译过的树」与「干净树」里摘要不同（已知盲区，待下次 tools/ 变更补排除项）。

独立审查另保存 findings 和 reviewer，不能仅用一个 exit_code 自证；日志语义、来源及是否独立仍需人工或独立Agent核验。此目录不保存真实患者资料、凭证或完整模型输入。

baseline-check-003.json 与 baseline-check-003.log 是 CHG-003 重绑（digest 82fffdbb…）时的归档记录，baseline-check-004.json 与 baseline-check-004.log 是 CHG-004 重绑（digest 1725eccf…）时的归档记录，均已过期，仅供追溯。

baseline-check.json 与 baseline-check.log 是本轮实际规约检查记录（EV-SPEC-005，CHG-005 重绑，digest 65e2ef64…，PASS + 32 项检查器测试），layer为spec_check、task为空、cases为空，不能用于把任何产品任务或AC场景标为完成。

baseline-check-001.json 与 baseline-check-001.log 是 CHG-002 之前、规约快照 3ae958d1… 的归档记录，已过期，仅供追溯，不能支撑任何当前状态。

baseline-check-002.json 与 baseline-check-002.log 是 CHG-002 重绑（digest cd98fcbd…）时的归档记录，已过期，仅供追溯。toolchain-001.json 与 toolchain-001.log 是 DEC-010 工具链事实（embedded-postgres 启动与连接）的真实运行输出，layer 为 spec_check 之外的工程验证记录，不能支撑任何产品任务完成。

toolchain-002.json 与 toolchain-002.log 是 TASK-001 把 embedded-postgres 依赖归入 tests/integration 后对 DEC-010 工具链事实的刷新记录（同一脚本 `services/api/scripts/verify-toolchain.mjs`，所有步骤 ok）；toolchain-001 保持为原始历史记录。
