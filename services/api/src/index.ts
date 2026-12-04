// 生产入口。DEC-005（登录方式）未决：没有真实认证适配器时拒绝启动，测试夹具不能进入生产。
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { buildApp } from './http/app.js';
import { createPool } from './db/pool.js';
import type { AuthAdapter } from './auth.js';
import { LocalFsStorage } from './storage/localfs.js';

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const databaseUrl = process.env.DATABASE_URL ?? fail('缺少 DATABASE_URL');
const adapterPath = process.env.AUTH_ADAPTER_MODULE ?? fail('未配置真实认证适配器（AUTH_ADAPTER_MODULE）。DEC-005 未决，测试夹具不得用于生产，拒绝启动。');
const cursorSecret = process.env.CURSOR_SECRET ?? fail('缺少 CURSOR_SECRET（游标签名密钥，至少 32 字符）');
const storageRoot = process.env.STORAGE_ROOT ?? fail('缺少 STORAGE_ROOT（原件存储目录，DEC-013）');

const mod = (await import(pathToFileURL(resolve(adapterPath)).href)) as { default?: unknown };
const auth = mod.default as AuthAdapter;
if (!auth || typeof auth.verify !== 'function') fail('AUTH_ADAPTER_MODULE 未导出 default AuthAdapter');

const pool = createPool(databaseUrl);
const storage = new LocalFsStorage(storageRoot);
try {
  await storage.init();
} catch (e) {
  fail(`原件存储目录不可用：${storageRoot}`);
}
const app = await buildApp({ pool, auth, cursorSecret, storage, logger: true });
const port = Number(process.env.PORT ?? 8080);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => app.close().then(() => pool.end()).then(() => process.exit(0)));
