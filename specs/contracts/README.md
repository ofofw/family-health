# 服务接口契约

openapi.json 是 SLC-001（4 个操作）与 SLC-002（17 个操作）的唯一 HTTP 形状定义。服务实现见 services/api；各切片的就绪审查与实现/证据状态以 specs/slices.json、specs/tasks.json 与 evidence/ 为准。它包含本地JSON Schema、错误、幂等语义、例子、RQ/INV引用。

本地检查会核对操作映射、安全声明、本地引用、对象必需字段、示例和必要错误响应；不声称实现了完整OpenAPI元模式或JSON Schema标准验证。CI接入时可另加标准工具，但不能替换业务验收。

API和测试生成物以后只能从这个文件生成（services/api/scripts/gen-contract.mjs，输出必须逐字节可复现；契约测试从 dist 重新生成比对，故跑测试前先构建）；生成器只解析文档内 $ref，外部 $ref 与循环 $ref 直接报错；生成文件不得手改。检查器要求每个操作声明 401/404/422/503 与成功响应（非 POST 为 200，POST 为 200/201/202 之一）且 POST 带幂等键与 409。新增行为先修订契约及验收。分页、幂等和身份的语义在切片中解释，不得从单个示例推断额外字段。
