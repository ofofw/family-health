// 清除任务入口：node dist/cli/purge.js（定期由外部调度执行；可重复运行）。
import { createPool } from '../db/pool.js';
import { runPurge } from '../maintenance/purge.js';
import { LocalFsStorage } from '../storage/localfs.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) { console.error('缺少 DATABASE_URL'); process.exit(2); }
const storageRoot = process.env.STORAGE_ROOT;
if (!storageRoot) { console.error('缺少 STORAGE_ROOT（原件存储目录）'); process.exit(2); }

const pool = createPool(databaseUrl, 1);
const storage = new LocalFsStorage(storageRoot);
try {
  await storage.init();
  const stats = await runPurge(pool, storage);
  console.log(JSON.stringify(stats));
} finally {
  await pool.end();
}
