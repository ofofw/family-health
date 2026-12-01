# services/api — 首切片（SLC-001）服务端

TypeScript（strict、NodeNext）+ Fastify 5 + pg 8，手写 SQL，无 ORM（DEC-010）。规约与实现之间只通过 `specs/contracts/openapi.json` 耦合：

- `npm run gen:contract` 从 openapi.json 可复现生成 `src/http/contract.generated.json`（含 sourceSha256）；契约测试会重新生成并逐字节比对，过期即失败。
- 请求/参数校验用 Ajv 2020（`src/contract.ts`），不使用 Fastify 自带 body schema：鉴权必须先于一切校验（401 → 400 JSON 语法 → 404 家庭资格 → 422 字段 → 409/201）。

## 命令

```bash
npm ci                 # 安装（版本由 package-lock.json 锁定）
npm run build          # 生成契约 + tsc → dist/
npm run migrate        # 执行迁移（需 DATABASE_URL）；不随服务启动自动执行
npm start              # 生产入口（见下）
npm test               # build + 契约测试 + 集成测试
```

集成测试在仓库 `tests/integration/`（独立 npm 包，先在那里 `npm ci`），用 embedded-postgres 启动真实 PostgreSQL，覆盖 AC-001~AC-014。

## 生产入口的硬约束

`dist/index.js` 需要 `DATABASE_URL`、`CURSOR_SECRET`（≥32 字符）和 `AUTH_ADAPTER_MODULE`（导出 `default { verify(token): Promise<{accountId}|null> }` 的模块）。DEC-005（登录方式）未决，仓库内**没有**生产适配器；测试夹具适配器只存在于 `tests/integration/harness.mjs`，入口在缺少适配器时拒绝启动。

## 关键设计（均源自契约）

- 幂等：单事务内 `insert … on conflict do nothing` 占键 + 业务写入 + 记录响应；并发同键在唯一索引上等待（`lock_timeout` 3s）→ 409 `IDEMPOTENCY_IN_PROGRESS` + `Retry-After`，或重放 201 + `Idempotency-Replayed: true`。作用域 accountId + operationId + familyId；载荷指纹按键规范化（键序无关）。
- 重放前重新验证当前账号对目标家庭的 active 资格；无资格 → 404，不回放缓存。
- 游标：HMAC-SHA256 绑定 accountId/familyId/pageSize/快照上界，`(created_at, id)` keyset，TTL 24h，严格 base64url；任何篡改/跨上下文/过期统一 422 `cursor invalid`。
- 错误：未预期错误统一 503 且不输出细节（客户端用同一幂等键重试）。
