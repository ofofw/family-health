// 生产入口（SLC-007）：账号与会话存于数据库，不再有可插拔认证适配器。
import { buildApp } from './http/app.js';
import { createPool } from './db/pool.js';
import { LocalFsStorage } from './storage/localfs.js';

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const databaseUrl = process.env.DATABASE_URL ?? fail('缺少 DATABASE_URL');
const cursorSecret = process.env.CURSOR_SECRET ?? fail('缺少 CURSOR_SECRET（游标签名密钥，至少 32 字符）');
const storageRoot = process.env.STORAGE_ROOT ?? fail('缺少 STORAGE_ROOT（原件存储目录，DEC-013）');

// 部署在反向代理之后时限流按 X-Forwarded-For 取来源 IP（DEC-034）；代理必须覆盖该头，否则客户端可伪造来源
const trustProxy = process.env.FH_TRUST_PROXY === '1';

const pool = createPool(databaseUrl);
const storage = new LocalFsStorage(storageRoot);
try {
  await storage.init();
} catch (e) {
  fail(`原件存储目录不可用：${storageRoot}`);
}
const app = await buildApp({ pool, cursorSecret, storage, logger: true, trustProxy });
const port = Number(process.env.PORT ?? 8080);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => pool.end()).then(() => process.exit(0)));
