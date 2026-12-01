# 验证证据

TASK-001（SLC-001 服务端）已产生 contract 与 integration 两层实现证据，见下文；验收场景 status 仍为 specified——集成测试使用夹具身份，不代表真实登录（DEC-005 未决）或真机验收，不把 AC 标为 verified。

task-001-contract.json/.log（EV-TASK-001-CONTRACT，layer=contract）：契约生成物新鲜度、覆盖面、示例可被运行时校验器接受、参数校验边界。task-001-integration.json/.log（EV-TASK-001-INTEGRATION，layer=integration）：AC-001~014 逐条对应的真实 PostgreSQL 集成测试。两者均绑定当前 spec_digest 与 code_digest；代码或规约任一变化即过期，必须重跑重绑。

task-001-review.json/.log 与 reviews/001-implementation.md 是第一轮独立审查（claude-sonnet-5-5，verdict ready，IR1-01~06）；task-001-review-2.json/.log 与 reviews/001-implementation-2.md 是第二轮复审（IR1-01/02/03/05/06 resolved，IR1-04 open 延后至下次契约变更，新增 IR2-01/02）；task-001-review-3.json/.log 与 reviews/001-implementation-3.md 是第三轮复审（核实 IR2-01 修复与证据链，新增 IR3-01）。审查记录同样绑定 code_digest，修复后即过期，仅作追溯；当前有效、被 TASK-001 引用的是 task-001-review-3。仍 open 的非阻断项（IR1-04 X-Request-Id 契约声明、IR2-02 缓存键无回归断言、IR3-01 verify-toolchain.mjs 缺省输出路径）延后到下次规约/契约变更处理，清单在 specs/tasks.json 的 TASK-001 note。

将来的证据JSON必须有：id、layer、task、spec_digest、code_digest、cases、command、exit_code、output_path、timestamp、environment。layer取spec_check/contract/integration/device/independent_review。output_path为仓库内实际输出文件；代码hash绑定apps/services/tests中的文件；未实现时不能提交产品完成证据。

独立审查另保存 findings 和 reviewer，不能仅用一个 exit_code 自证；日志语义、来源及是否独立仍需人工或独立Agent核验。此目录不保存真实患者资料、凭证或完整模型输入。

baseline-check.json 与 baseline-check.log 是本轮实际规约检查记录，layer为spec_check、task为空、cases为空，不能用于把任何产品任务或AC场景标为完成。

baseline-check-001.json 与 baseline-check-001.log 是 CHG-002 之前、规约快照 3ae958d1… 的归档记录，已过期，仅供追溯，不能支撑任何当前状态。

baseline-check-002.json 与 baseline-check-002.log 是 CHG-002 重绑（digest cd98fcbd…）时的归档记录，已过期，仅供追溯。toolchain-001.json 与 toolchain-001.log 是 DEC-010 工具链事实（embedded-postgres 启动与连接）的真实运行输出，layer 为 spec_check 之外的工程验证记录，不能支撑任何产品任务完成。

toolchain-002.json 与 toolchain-002.log 是 TASK-001 把 embedded-postgres 依赖归入 tests/integration 后对 DEC-010 工具链事实的刷新记录（同一脚本 `services/api/scripts/verify-toolchain.mjs`，所有步骤 ok）；toolchain-001 保持为原始历史记录。
