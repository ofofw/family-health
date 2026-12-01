// 显式迁移：node dist/cli/migrate.js（不随服务启动自动执行）。
import { createPool } from '../db/pool.js';
import { migrate } from '../db/migrations.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) { console.error('缺少 DATABASE_URL'); process.exit(2); }
const pool = createPool(databaseUrl, 1);
const client = await pool.connect();
try {
  const applied = await migrate(client);
  console.log(`applied: ${applied.length ? applied.join(', ') : '(none, already up to date)'}`);
} finally {
  client.release();
  await pool.end();
}
