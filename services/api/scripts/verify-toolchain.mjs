// 记录 DEC-010 工具链中“embedded-postgres 可启动并连接”这一事实的真实运行输出。
// 用法：node scripts/verify-toolchain.mjs <新输出路径.json>  （在 services/api 下执行；services/api 与 tests/integration 都需先 npm ci）
// 输出路径为必填参数且不得已存在（IR3-01：缺省路径曾指向历史证据，无参数运行会覆盖它）。刷新证据时传入新路径，如 ../../evidence/toolchain-003.json。
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
const outFile = process.argv[2];
if (!outFile || outFile.startsWith('-')) { console.error('用法: node scripts/verify-toolchain.mjs <新输出路径.json>（必填，不允许覆盖已有文件）'); process.exit(2); }
if (existsSync(outFile)) { console.error(`拒绝覆盖已存在的证据文件: ${outFile}`); process.exit(2); }

const api = createRequire(new URL('../package.json', import.meta.url));
const test = createRequire(new URL('../../../tests/integration/package.json', import.meta.url));
// 依赖归属：embedded-postgres 只由 tests/integration 声明（集成测试专用），其余由 services/api 声明
const EmbeddedPostgres = test('embedded-postgres').default; // ESM 包经 CJS 互操作暴露为 { default }
const { Client } = api('pg');
const OWNERS = { fastify: api, pg: api, ajv: api, 'ajv-formats': api, typescript: api, 'embedded-postgres': test };
function version(req, name) {
  // 多数包的 exports 不暴露 ./package.json：从入口文件向上找到同名包的 package.json
  for (let dir = dirname(req.resolve(name)); ; dir = dirname(dir)) {
    const pj = join(dir, 'package.json');
    if (existsSync(pj)) {
      const j = JSON.parse(readFileSync(pj, 'utf8'));
      if (j.name === name) return j.version;
    }
    if (dirname(dir) === dir) throw new Error(`找不到 ${name} 的 package.json`);
  }
}

const out = {
  timestamp: new Date().toISOString(),
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  packages: Object.fromEntries(Object.entries(OWNERS).map(([n, req]) => [n, version(req, n)])),
  steps: [],
};
const step = (name, ok, detail = {}) => { out.steps.push({ name, ok, ...detail }); if (!ok) process.exitCode = 1; };

const port = 54000 + Math.floor(Math.random() * 1000);
// PG 日志走 stderr，保持 stdout 只有结果 JSON
const pg = new EmbeddedPostgres({ databaseDir: './.data/verify', user: 'postgres', password: 'verify', port, persistent: false, onLog: m => process.stderr.write(`[pg] ${m}`) });
try {
  await pg.initialise(); await pg.start();
  step('start', true, { port });
  await pg.createDatabase('verify');
  const c = new Client({ host: '127.0.0.1', port, user: 'postgres', password: 'verify', database: 'verify' });
  await c.connect();
  const v = await c.query('select version()');
  step('connect_over_tcp', true, { version: v.rows[0].version });
  await c.query('create table t(id uuid primary key default gen_random_uuid(), n int)');
  await c.query('begin'); await c.query('insert into t(n) values (1)'); await c.query('rollback');
  const rolled = await c.query('select count(*)::int as c from t');
  step('transaction_rollback', rolled.rows[0].c === 0, { rows_after_rollback: rolled.rows[0].c });
  await c.query('insert into t(n) values (1),(2)');
  const r = await c.query('select count(*)::int as c from t');
  step('write_read', r.rows[0].c === 2, { rows: r.rows[0].c });
  await c.end();
} catch (e) { step('error', false, { message: e.message }); }
finally { try { await pg.stop(); step('stop', true); } catch (e) { step('stop', false, { message: e.message }); } rmSync('./.data', { recursive: true, force: true }); }
const tsc = spawnSync('npx', ['tsc', '--version'], { encoding: 'utf8' });
step('tsc_available', tsc.status === 0, { version: (tsc.stdout || '').trim() });
out.ok = out.steps.every(s => s.ok);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
