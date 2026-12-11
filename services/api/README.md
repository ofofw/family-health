# services/api — 服务端（SLC-001 家庭与成员、SLC-002 收纳与资料管理）

TypeScript（strict、NodeNext）+ Fastify 5 + pg 8，手写 SQL，无 ORM（DEC-010）。规约与实现之间只通过 `specs/contracts/openapi.json` 耦合：

- `npm run gen:contract` 从 openapi.json 可复现生成 `src/http/contract.generated.json`（含 sourceSha256）；契约测试会重新生成并逐字节比对，过期即失败。
- 请求/参数校验用 Ajv 2020（`src/contract.ts`），不使用 Fastify 自带 body schema。处理顺序即法：鉴权 401 → JSON 语法 400 → 家庭资格 404 → 对象可见性 404 → 字段/查询校验 422 → 幂等占用/重放 409 或 201/200 → 版本/状态冲突 409 → 写入。路由层错误（畸形 URL、路径参数超长）发生在任何钩子之前，经 `frameworkErrors` 走同一顺序：未认证 401，其余 400 BAD_REQUEST，必备响应头与 Error 形状不变。

## 命令

```bash
npm ci                 # 安装（版本由 package-lock.json 锁定）
npm run build          # 生成契约 + tsc → dist/
npm run migrate        # 执行迁移（需 DATABASE_URL）；不随服务启动自动执行
npm start              # 生产入口（见下）
npm test               # build + 契约测试 + 集成测试（slc001、slc002、slc002-review 与五个 slc006-*，串行）
node dist/cli/purge.js # 回收站清除任务（需 DATABASE_URL、STORAGE_ROOT；由外部调度定期执行，可重复运行）
```

集成测试在仓库 `tests/integration/`（独立 npm 包，先在那里 `npm ci`），用 embedded-postgres 启动真实 PostgreSQL，逐响应校验契约：`slc001.test.mjs` 覆盖 AC-001~AC-014，`slc002.test.mjs` 覆盖 AC-101/107/108/113/114/117/118 及会话状态机、游标，`slc002-review.test.mjs` 覆盖 AC-102/103/105/109/110/111/112/115/116/121、INV-007 删除解除关联及识别任务串行/重放/失败映射/重启恢复/处理顺序（识别端口与重复检测器经 `startHarness({ recognition, duplicateDetector })` 注入，闸门式假端口控制完成时机；只验证状态迁移与数据规则，**不代表真实 OCR 识别质量**）。 SLC-006 的五个文件共用 `slc006-fixture.mjs`：`slc006-search.test.mjs` 覆盖 AC-601~606 与 AC-104（查档搜索、片段与删除流转），`slc006-pagetext.test.mjs` 钉住逐页正文的写入、替换与 20000 码点上限，`slc006-indicators.test.mjs` 覆盖 AC-607/608/615 与 AC-106，`slc006-follows.test.mjs` 覆盖 AC-609~612，`slc006-propagation.test.mjs` 覆盖 AC-613/614（删除与改归属传播到搜索、指标与关注）。夹具收尾会等服务端确认连接全部关闭后再关库（IR9R-05）。身份与数据库状态由夹具构造——这是服务端集成层证据，不是真实登录或真机验收。

## 生产入口的硬约束

`dist/index.js` 需要 `DATABASE_URL`、`CURSOR_SECRET`（≥32 字符）、`STORAGE_ROOT`（原件目录）和 `AUTH_ADAPTER_MODULE`（导出 `default { verify(token): Promise<{accountId}|null> }` 的模块）。DEC-005（登录方式）未决，仓库内**没有**生产适配器；测试夹具适配器只存在于 `tests/integration/harness.mjs`，入口在缺少适配器时拒绝启动。

## 模块

- `http/`：`app.ts`（错误映射：`Error.conflict` 只随 VERSION_CONFLICT；路由级 bodyLimit 兜底 413 + close；其余未预期错误统一 503 不输出细节）、`routes.ts`（SLC-001）、`documents.ts`（SLC-002 十个操作；`completeUpload` 在封装插件内用流式 parser，不影响全局 JSON parser）、`review.ts`（SLC-002 操作 11–17：识别任务、批量确认、补录、驳回、重复候选、确认/撤销关联）、`shared.ts`（资格/可见性/冲突等共用助手）、`validate.ts`（Ajv 校验 + 部分日期显式日历校验 + 幂等写入/空体动作的请求形状校验；内置 content-type 解析器已移除，统一走自定义解析器，空体带 `application/json` 也受理）。
- `db/`：`migrations.ts`（v1 家庭/患者、v2 收纳、v3 识别核对：`recognition_tasks`（同资料同版本进行中任务唯一索引）、`observations`（pending/confirmed/dismissed，check 约束固化状态不变量）、`duplicate_links`（主/重复双侧唯一））、`repository.ts`（幂等：占键/重放/墓碑）、`documents.ts`（会话状态机、资料字段与回收站流转、keyset 列表、重复折叠）、`observations.ts`（观察值与重复关联）、`recognition.ts`（任务状态机；完成时只写仍 pending 的字段、先删旧 pending 观察值再插新候选、不改资料 version）。
- `recognition/`：`port.ts`（`RecognitionPort`/`DuplicateDetector` 接口，DEC-012）、`standin.ts`（按 sha256 固定输出的确定性替身与内容指纹）、`executor.ts`（API 进程内执行器：每资料串行链、不同资料并行、启动时重新入队中断在 processing 的任务、关闭时有上限等待；端口输出不合规按 `recognition_unavailable` 失败且不写一行）。**单进程假设**：多实例部署需改为外部队列/租约，当前唯一索引只兜底同资料同版本的并发发起。数据修改 CTE 的结果只能经 `returning` 读回（主查询快照看不到本语句写入的表行）。
- `media/inspect.ts`：字节级检查——魔数 + 头部结构（JPEG/PNG/WebP 尺寸、PDF 页数），不依赖外部库；类型上限图片 20 MiB、PDF 50 MiB、PDF ≤ 200 页（DEC-015）。
- `storage/`：`port.ts` 接口 + `localfs.ts` 首版本地目录实现（sha256 寻址、不可变；临时文件 → `commit` 原子落位）。字节不进数据库，只存 `source_files` 元数据。
- `maintenance/purge.ts`：回收站到期资料（含孤儿原件、幂等键墓碑化）与到期 30 天的未保存上传会话；批 500、`for update skip locked`、每批独立事务；对象删除在提交后尽力而为。

## 关键设计（均源自契约）

- 幂等：单事务内 `insert … on conflict do nothing` 占键 + 业务写入 + 记录响应；并发同键在唯一索引上等待（`lock_timeout` 3s）→ 409 `IDEMPOTENCY_IN_PROGRESS` + `Retry-After`，或重放 201 + `Idempotency-Replayed: true`。作用域 accountId + operationId + familyId；载荷指纹按键规范化（键序无关）。资源清除后其键变墓碑：同键请求一律 404、不重建。
- 重放前重新验证当前账号对目标家庭的 active 资格；无资格 → 404，不回放缓存。
- `completeUpload`：PUT 无幂等键；先流式核对长度与摘要、再可解码性，任一不通过即 413/422、会话 `failed` 带原因、不保留字节；通过后先持久化原件再同事务写元数据。同字节重放返回同一资料（`Upload-Replayed: true`），不同字节 409；资料已删除/已清除时重放按 404，客户端不得据此自动重传。
- 资料：软删除进回收站（`purgeAt = deletedAt + 30 天`），读取/下载/修改统一 404，`restoreDocument` 幂等恢复并 version+1；`PATCH` 每字段一个 action（set/accept/dismiss/clear），`expectedVersion` 乐观并发。
- 游标：HMAC-SHA256 v2，绑定 accountId/familyId/pageSize/全部过滤条件摘要/首屏快照上界，`(created_at, id)` keyset，TTL 24h，严格 base64url；任何篡改/跨上下文/过期统一 422 `cursor invalid`。
- 识别核对：观察值与资料各自独立计版本人工写入各自 version+1（`conflict.resource` 区分 observation/document）；批量确认整批原子（任一项不属于本资料 404、版本不符 409、已驳回 409，整批不写）；补录创建即 confirmed、confidence 为 null；已确认的观察值也可驳回，驳回后不出现在任何结果集；识别写候选不改资料 version（INV-005）。重复关联未确认前不合并任何值；确认后重复资料在列表与核对队列折叠到主资料；一条资料同时最多一条关联；撤销、删除任一侧都会解除关联并给对方 version+1（INV-007/INV-009）。
- 错误：未预期错误（含存储故障）统一 503 且不输出细节（客户端用同一幂等键重试）；`Error.message` 为稳定通用文案，不回显患者、家庭或底层存储信息。
