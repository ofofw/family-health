// 测试夹具：真实 PostgreSQL + services/api 构建产物。
// 夹具会话与 SQL 种子只用于验证切片边界：`ok.<name>` 是直写 sessions 表的真实会话（服务端用同一套会话校验），
// 夹具账号没有手机号与密码，不能登录；走真实登录的用例（SLC-007）从全新数据库开始。
import EmbeddedPostgres from 'embedded-postgres';
import { Client, Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { buildApp } from '../../services/api/dist/http/app.js';
import { migrate } from '../../services/api/dist/db/migrations.js';
import { validateResponse } from '../../services/api/dist/contract.js';
import { LocalFsStorage } from '../../services/api/dist/storage/localfs.js';

import contract from '../../services/api/dist/http/contract.generated.json' with { type: 'json' };

export const CURSOR_SECRET = randomUUID() + randomUUID();
export const key = () => 'k-' + randomUUID();
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** 夹具会话：`ok.<name>` 为有效会话（摘要写入 sessions 表），`revoked.<name>` 与其他一切为失效/错误凭证（字符集遵循 RFC 6750 b64token）。 */
export const fixtureToken = name => `ok.${name}`;

/**
 * 识别端口与重复内容检测可注入（TASK-004）：缺省是 services/api 自带的确定性替身。
 * recognition/duplicateDetector 为测试替身对象，直接传入 buildApp。
 */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** 等到本库没有其他客户端连接再继续；超时则如实记录并照常关库（不让收尾挂死）。 */
async function waitOtherClientBackendsGone(control, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { rows } = await control.query(
      `select count(*)::int as n from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'`,
    );
    if (rows[0].n === 0) return;
    if (Date.now() > deadline) {
      process.stderr.write(`[harness] 收尾：${timeoutMs}ms 后仍有 ${rows[0].n} 条客户端连接未关闭，照常关库\n`);
      return;
    }
    await sleep(20);
  }
}

export async function startHarness({ recognition, duplicateDetector, trustProxy = true, logSink } = {}) {
  const port = 55000 + Math.floor(Math.random() * 4000);
  const dir = mkdtempSync(join(tmpdir(), 'fh-pg-'));
  // PG 日志走 stderr：node --test 的子进程用 stdout 传序列化结果，日志打到 stdout 会偶发污染报告流
  const pg = new EmbeddedPostgres({
    databaseDir: dir, user: 'postgres', password: 'test', port, persistent: false,
    initdbFlags: ['-A', 'trust'], postgresFlags: ['-k', dir],
    onLog: msg => process.stderr.write(`[pg] ${msg}`),
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('slc001');
  const poolOptions = { host: '127.0.0.1', port, user: 'postgres', password: 'test', database: 'slc001' };
  const pool = new Pool({ ...poolOptions, max: 16 });
  // IR9R-05：池内空闲连接出错时 pg-pool 会 emit('error')，没有监听者就是未捕获异常。
  // 运行期间照旧抛出（不吞产品或断言缺陷）；只有已进入收尾阶段的报错降为 stderr 记录。
  let stopping = false;
  pool.on('error', err => {
    if (!stopping) throw err;
    process.stderr.write(`[harness] 收尾阶段池内连接报错（已忽略）：${err.message}\n`);
  });
  const client = await pool.connect();
  await migrate(client);
  client.release();

  // 原件存储端口：每次一个临时目录（DEC-013 本地文件系统适配器），与生产同一实现
  const storageRoot = mkdtempSync(join(tmpdir(), 'fh-store-'));
  const storage = new LocalFsStorage(storageRoot);
  await storage.init();

  // 限流器时钟：用例用它拨过 10 分钟窗口（h.advance），不依赖真实等待
  const clock = { now: Date.now() };
  const accounts = new Map();
  // logSink：传入数组时把服务端日志（pino JSON 行，info 级）收进数组，供「日志不含密码或令牌」的断言使用；否则 FH_LOG=1 打到 stdout
  const logger = Array.isArray(logSink) ? { level: 'info', stream: { write: s => logSink.push(s) } } : process.env.FH_LOG === '1';
  const app = await buildApp({ pool, cursorSecret: CURSOR_SECRET, storage, recognition, duplicateDetector, logger, trustProxy, now: () => clock.now });
  const h = {
    app,
    pool,
    port,
    storage,
    storageRoot,
    account(name) {
      if (!accounts.has(name)) accounts.set(name, randomUUID());
      return accounts.get(name);
    },
    token(name) {
      h.account(name);
      return fixtureToken(name);
    },
    /** 拨快限流器时钟。 */
    advance(ms) {
      clock.now += ms;
    },
    /** 清空进程内限流计数（同一来源 IP 的负向用例之间调用）。 */
    resetRateLimit() {
      app.rateLimiter.reset();
    },
    /**
     * 清空家庭世界（家庭及其级联的全部业务数据、幂等键、待注册项），保留 accounts / sessions 与限流计数。
     * 单家庭服务器（DEC-032）与一号一家（DEC-030）之后，每个经接口创建家庭的用例都要从「还没有家庭、调用者没有资格」起步。
     */
    async resetWorld() {
      const { rows } = await pool.query(`select tablename from pg_tables where schemaname = 'public' and tablename not in ('accounts', 'sessions', 'schema_migrations') order by tablename`);
      assert.ok(rows.length >= 2, '夹具：表清单异常');
      await pool.query(`truncate table ${rows.map(r => r.tablename).join(', ')} cascade`);
    },
    /**
     * 回到全新服务器（SLC-007 走真实登录的用例之间调用）：在 resetWorld 之上再清空 accounts / sessions，
     * 夹具账号名一并忘记（下次使用会得到新的账号 ID 与会话），限流计数也清零。
     */
    async resetAll() {
      await h.resetWorld();
      await pool.query(`truncate table accounts cascade`);
      accounts.clear();
      app.rateLimiter.reset();
    },
    /** 把已登记账号与它的夹具会话写入 accounts / sessions 表（memberships 外键、会话校验都需要）。 */
    async ensureAccounts() {
      for (const [name, id] of accounts) {
        await h.pool.query('insert into accounts (id) values ($1) on conflict (id) do nothing', [id]);
        await h.pool.query('insert into sessions (token_digest, account_id) values ($1, $2) on conflict (token_digest) do nothing', [sha256(fixtureToken(name)), id]);
      }
    },
    async stop() {
      stopping = true;
      await app.close();
      // IR9R-05：pg-pool 3.14 的 end() 在连接真正关闭前就回调（_pulseQueue 的 ending 分支同步清空 _clients）。
      // 若紧接着关库，embedded-postgres 的快速关库会杀掉还在处理 Terminate 的后端，连接报错成为无人处理的 error 事件 → 假失败。
      // 这里用一条不属于池的控制连接，等服务端确认本库已无其他客户端连接后再关库。
      const control = new Client(poolOptions);
      control.on('error', err => process.stderr.write(`[harness] 收尾阶段控制连接报错（已忽略）：${err.message}\n`));
      await control.connect();
      await pool.end();
      await waitOtherClientBackendsGone(control);
      await control.end();
      await pg.stop();
      rmSync(dir, { recursive: true, force: true });
      rmSync(storageRoot, { recursive: true, force: true });
    },
  };
  h.api = makeClient(h);
  return h;
}

const OPERATIONS = Object.entries(contract.operations).map(([id, op]) => ({
  id,
  method: op.method,
  regex: new RegExp('^' + op.path.replace(/\{[^/}]+\}/g, '[^/]+') + '$'),
  responses: op.responses,
}));

/**
 * 调用并做契约级断言：状态码必须在契约内、JSON body 符合 schema、契约声明的响应头齐全且符合各自 schema。
 * body/raw 为 JSON 请求；bytes/stream + contentType 为二进制请求（上传）；生成物 schema 为 null 的响应按二进制原样返回（原件）。
 */
export function makeClient(h) {
  return async function api(method, url, { as, headers = {}, body, raw, bytes, stream, contentType, query } = {}) {
    // 先登记账号名再落库：首次使用的 `ok.<name>` 也要有真实会话行（服务端只认 sessions 表）
    const token = as === undefined ? undefined : h.token(as);
    await h.ensureAccounts();
    const target = query ? `${url}?${new URLSearchParams(query)}` : url;
    const payload = { method, url: target, headers: { ...headers } };
    if (token !== undefined) payload.headers.authorization = `Bearer ${token}`;
    if (stream !== undefined) {
      assert.ok(contentType, '夹具：stream 请求必须给 contentType');
      payload.headers['content-type'] = contentType;
      payload.payload = stream;
    } else if (bytes !== undefined) {
      assert.ok(contentType, '夹具：bytes 请求必须给 contentType');
      payload.headers['content-type'] = contentType;
      payload.payload = bytes;
    } else if (raw !== undefined) {
      payload.headers['content-type'] = 'application/json';
      payload.payload = raw;
    } else if (body !== undefined) {
      payload.payload = JSON.stringify(body);
    }
    const res = await h.app.inject(payload);
    const ctx = `${method} ${target} → ${res.statusCode}`;
    const op = OPERATIONS.find(o => o.method === method && o.regex.test(url.split('?')[0]));
    assert.ok(op, `契约无此操作 ${ctx}`);
    const declared = op.responses[String(res.statusCode)];
    assert.ok(declared, `契约外状态码 ${ctx}: ${res.body}`);
    const binary = declared.schema === null && res.statusCode === 200;
    let parsed = null;
    if (!binary) {
      try {
        parsed = JSON.parse(res.body);
      } catch {
        assert.fail(`响应不是 JSON ${ctx}: ${res.body}`);
      }
      const violations = validateResponse(op.id, res.statusCode, parsed);
      assert.equal(violations, null, `响应不符合契约 ${op.id} ${res.statusCode}: ${JSON.stringify(violations)}\n${res.body}`);
    }
    // Cache-Control 必备；取值以契约常量为准（JSON 响应 no-store；原件 private, no-store）
    const cacheSpec = declared.headers['Cache-Control']?.schema ?? {};
    assert.equal(res.headers['cache-control'], cacheSpec.const ?? 'no-store', `Cache-Control 与契约不符 (${ctx})`);
    // 必备响应头由生成物的 header.required 驱动（Cache-Control、X-Request-Id、WWW-Authenticate、Idempotency-Replayed）；
    // Retry-After 仅在 409 + IDEMPOTENCY_IN_PROGRESS 时必备（契约描述语义，openapi 未标 required）
    const conditional = res.statusCode === 409 && parsed.code === 'IDEMPOTENCY_IN_PROGRESS' ? ['Retry-After'] : [];
    for (const [name, spec] of Object.entries(declared.headers)) {
      const value = res.headers[name.toLowerCase()];
      if (spec.required || conditional.includes(name)) assert.ok(value !== undefined, `缺响应头 ${name} (${ctx})`);
      if (value === undefined) continue;
      const schema = spec.schema;
      if (schema.type === 'boolean') assert.ok(['true', 'false'].includes(value), `${name} 应为布尔 ${ctx}`);
      if (schema.type === 'integer') assert.ok(/^\d+$/.test(value), `${name} 应为整数 ${ctx}`);
      if (schema.type === 'string') {
        if (schema.minLength !== undefined) assert.ok(value.length >= schema.minLength, `${name} 长度应 ≥ ${schema.minLength} (${ctx})`);
        if (schema.maxLength !== undefined) assert.ok(value.length <= schema.maxLength, `${name} 长度应 ≤ ${schema.maxLength}，实际 ${value.length} (${ctx})`);
        if (schema.pattern !== undefined) assert.ok(new RegExp(schema.pattern).test(value), `${name} 不符合 pattern ${schema.pattern} (${ctx})`);
      }
      if (schema.minimum !== undefined) assert.ok(Number(value) >= schema.minimum, `${name} 应 ≥ ${schema.minimum} ${ctx}`);
      if (schema.const !== undefined) assert.equal(value, schema.const, `${name} 常量不符 ${ctx}`);
    }
    // Retry-After 仅 IDEMPOTENCY_IN_PROGRESS 必须返回；其他 409/4xx 不得携带
    if (!binary && res.statusCode === 409 && parsed.code !== 'IDEMPOTENCY_IN_PROGRESS') assert.equal(res.headers['retry-after'], undefined, `CONFLICT 不应带 Retry-After (${ctx})`);
    if (res.statusCode >= 400) {
      assert.equal(parsed.requestId, res.headers['x-request-id'], `requestId 应与 X-Request-Id 一致 ${ctx}`);
    }
    return { status: res.statusCode, headers: res.headers, body: parsed, rawBody: res.rawPayload, text: res.body, ctx };
  };
}

// ---------- SQL 夹具 ----------

export async function seedFamily(h, { displayName = '种子家庭', members = [], patients = [] } = {}) {
  // members: 'name' | { name, role?, status? } | { accountId, role?, status? }
  const memberRows = members.map(m =>
    typeof m === 'string' ? { accountId: h.account(m), role: 'member', status: 'active' }
    : { accountId: m.accountId ?? h.account(m.name), role: m.role ?? 'member', status: m.status ?? 'active' },
  );
  await h.ensureAccounts();
  const familyId = randomUUID();
  await h.pool.query(`insert into families (id, display_name) values ($1, $2)`, [familyId, displayName]);
  for (const m of memberRows) {
    await h.pool.query(
      `insert into memberships (family_id, account_id, role, status) values ($1, $2, $3, $4)
       on conflict (family_id, account_id) do update set role = excluded.role, status = excluded.status`,
      [familyId, m.accountId, m.role, m.status],
    );
  }
  const patientIds = [];
  for (const p of patients) {
    const id = randomUUID();
    await h.pool.query(
      `insert into patients (id, family_id, display_name, birth_date, created_at) values ($1, $2, $3, $4, $5)`,
      [id, familyId, p.displayName ?? '种子患者', p.birthDate ?? null, p.createdAt ?? new Date()],
    );
    patientIds.push(id);
  }
  return { familyId, patientIds };
}

export async function revoke(h, familyId, accountId) {
  const r = await h.pool.query(`update memberships set status = 'removed', version = version + 1 where family_id = $1 and account_id = $2 and status = 'active'`, [familyId, accountId]);
  assert.equal(r.rowCount, 1, '夹具：应有 1 条有效资格被撤销');
}

export async function counts(h) {
  const q = async t => Number((await h.pool.query(`select count(*)::int as n from ${t}`)).rows[0].n);
  return { families: await q('families'), patients: await q('patients'), memberships: await q('memberships'), idem: await q('idempotency_keys') };
}

/** 账号/会话/成员相关统计（SLC-007）：账号总数、会话总数、未撤销会话、待注册项、有效成员。 */
export async function authCounts(h) {
  const q = async (sql, args = []) => Number((await h.pool.query(sql, args)).rows[0].n);
  return {
    accounts: await q(`select count(*)::int as n from accounts`),
    registered: await q(`select count(*)::int as n from accounts where phone is not null`),
    sessions: await q(`select count(*)::int as n from sessions`),
    liveSessions: await q(`select count(*)::int as n from sessions where revoked_at is null`),
    invites: await q(`select count(*)::int as n from member_invites`),
    families: await q(`select count(*)::int as n from families`),
    activeMembers: await q(`select count(*)::int as n from memberships where status = 'active'`),
  };
}

export function familiesPath(familyId) {
  return `/families/${familyId}`;
}
export function patientsPath(familyId) {
  return `/families/${familyId}/patients`;
}
export function patientPath(familyId, patientId) {
  return `/families/${familyId}/patients/${patientId}`;
}
// SLC-002 路径
export function uploadSessionsPath(familyId) {
  return `/families/${familyId}/upload-sessions`;
}
export function uploadSessionPath(familyId, uploadSessionId) {
  return `/families/${familyId}/upload-sessions/${uploadSessionId}`;
}
export function uploadContentPath(familyId, uploadSessionId) {
  return `/families/${familyId}/upload-sessions/${uploadSessionId}/content`;
}
export function documentsPath(familyId) {
  return `/families/${familyId}/documents`;
}
export function documentPath(familyId, documentId) {
  return `/families/${familyId}/documents/${documentId}`;
}
export function originalPath(familyId, documentId, sourceFileId) {
  return `/families/${familyId}/documents/${documentId}/originals/${sourceFileId}/content`;
}
export function restorationPath(familyId, documentId) {
  return `/families/${familyId}/documents/${documentId}/restoration`;
}

/** 夹具统计：资料/原件/会话/幂等键（含墓碑）。 */
export async function documentCounts(h) {
  const q = async (sql, args = []) => (await h.pool.query(sql, args)).rows[0];
  return {
    documents: Number((await q(`select count(*)::int as n from documents`)).n),
    sourceFiles: Number((await q(`select count(*)::int as n from source_files`)).n),
    uploadSessions: Number((await q(`select count(*)::int as n from upload_sessions`)).n),
    idem: Number((await q(`select count(*)::int as n from idempotency_keys`)).n),
    tombstones: Number((await q(`select count(*)::int as n from idempotency_keys where status = 'tombstone'`)).n),
  };
}
