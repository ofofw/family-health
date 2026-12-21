// SLC-007 集成测试：AC-701 ~ AC-713、AC-720 ~ AC-725，逐条对应 specs/acceptance.json。
// 走真实登录的用例都从「全新服务器」开始（h.resetAll：清空全部表、忘记夹具账号、清零限流）；
// 夹具会话 `ok.<name>` 只在 AC-720 里充当「没有资格的账号」。这是服务端集成层证据，不是 App 或真机验收。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { startHarness, key, authCounts } from './harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REGISTER = '/accounts/register';
const LOGIN = '/accounts/login';
const SESSION = '/accounts/session';
const CURRENT = '/accounts/current';
const PASSWORD = '/accounts/password';
const membersPath = familyId => `/families/${familyId}/members`;
const memberPath = (familyId, ref) => `/families/${familyId}/members/${ref}`;
const memberPasswordPath = (familyId, accountId) => `/families/${familyId}/members/${accountId}/password`;
const patientsPath = familyId => `/families/${familyId}/patients`;

let h;
let logs; // 服务端日志（pino JSON 行）
before(async () => {
  logs = [];
  h = await startHarness({ logSink: logs });
});
after(async () => {
  await h?.stop();
});

const ok = (res, status) => assert.equal(res.status, status, res.ctx + ' ' + res.text);
const register = (phone, password, displayName, headers) => h.api('POST', REGISTER, { body: { phone, password, displayName }, headers });
const login = (phone, password) => h.api('POST', LOGIN, { body: { phone, password } });
const bearer = token => ({ authorization: `Bearer ${token}` });
const createFamily = (token, displayName = '我们的家') => h.api('POST', '/families', { headers: { ...bearer(token), 'idempotency-key': key() }, body: { displayName } });
const addMember = (token, familyId, phone) => h.api('POST', membersPath(familyId), { headers: { ...bearer(token), 'idempotency-key': key() }, body: { phone } });
const listMembers = token => familyId => h.api('GET', membersPath(familyId), { headers: bearer(token) });

/** 全新服务器 + 首个账号 A（管理员）建家；返回 { a: {token, account, familyId} }。 */
async function freshAdmin(password = 'mi-ma-0001') {
  await h.resetAll();
  const a = await register('13800000001', password, '甲');
  ok(a, 201);
  const fam = await createFamily(a.body.sessionToken);
  ok(fam, 201);
  return { token: a.body.sessionToken, account: a.body.account, familyId: fam.body.family.id, password };
}

/** 把手机号添加进家庭并完成注册（成员）。 */
async function addAndRegister(admin, phone, password, displayName) {
  const added = await addMember(admin.token, admin.familyId, phone);
  ok(added, 201);
  assert.equal(added.body.status, 'pending');
  const reg = await register(phone, password, displayName);
  ok(reg, 201);
  return { token: reg.body.sessionToken, account: reg.body.account, session: reg.body, added };
}

const median = xs => {
  const s = [...xs].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const stripRequestId = res => {
  const { requestId, ...rest } = res.body;
  assert.ok(requestId, '错误响应带 requestId');
  return rest;
};

test('AC-701 首个账号注册 → 建家 → 读取当前账号：membership/canCreateFamily 按步骤变化', async () => {
  await h.resetAll();
  const a = await register('13800000001', 'mi-ma-0001', '甲');
  ok(a, 201);
  assert.match(a.body.sessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a.body.account.phone, '13800000001');
  assert.equal(a.body.account.displayName, '甲');
  assert.equal(a.body.account.mustChangePassword, false);
  assert.equal(a.body.membership, null);
  assert.equal(a.body.family, null);
  assert.equal(a.body.canCreateFamily, true);
  const fam = await createFamily(a.body.sessionToken);
  ok(fam, 201);
  assert.equal(fam.body.currentMembership.role, 'admin');
  assert.equal(fam.body.currentMembership.status, 'active');
  assert.equal(fam.body.currentMembership.accountId, a.body.account.id);
  const cur = await h.api('GET', CURRENT, { headers: bearer(a.body.sessionToken) });
  ok(cur, 200);
  assert.deepEqual(cur.body.membership, fam.body.currentMembership);
  assert.equal(cur.body.family.id, fam.body.family.id);
  assert.equal(cur.body.canCreateFamily, false);
  assert.equal(cur.body.account.id, a.body.account.id);
  assert.ok(!('sessionToken' in cur.body), '当前账号不返回令牌');
});

test('AC-702 注册被拒不透露手机号是否已注册：三种情形同为 403 REGISTRATION_CLOSED', async () => {
  await h.resetAll();
  const a = await register('13800000001', 'mi-ma-0001', '甲');
  ok(a, 201);
  const before = await authCounts(h);
  const b1 = await register('13900000002', 'mi-ma-0002', '乙');
  ok(b1, 403);
  assert.equal(b1.body.code, 'REGISTRATION_CLOSED');
  const fam = await createFamily(a.body.sessionToken);
  ok(fam, 201);
  const b2 = await register('13900000002', 'mi-ma-0002', '乙');
  ok(b2, 403);
  const a2 = await register('13800000001', 'another-pass-1', '甲');
  ok(a2, 403);
  assert.equal(a2.body.code, 'REGISTRATION_CLOSED');
  assert.deepEqual(stripRequestId(b2), stripRequestId(b1));
  assert.deepEqual(stripRequestId(a2), stripRequestId(b1));
  for (const r of [b1, b2, a2]) {
    assert.deepEqual(Object.keys(r.body).sort(), ['code', 'message', 'requestId']);
    assert.equal(r.headers['idempotency-replayed'], undefined);
  }
  assert.deepEqual(await authCounts(h), { ...before, families: before.families + 1, activeMembers: before.activeMembers + 1 }, '被拒的注册不建账号、不发令牌（只多了 A 建的家与管理员资格）');
  const relogin = await login('13800000001', 'mi-ma-0001');
  ok(relogin, 200);
  assert.equal(relogin.body.account.id, a.body.account.id);
});

test('AC-703 数据库与服务端日志里只有哈希与摘要：密码与令牌明文不出现在响应之外', async () => {
  await h.resetAll();
  const password = 'ming-wen-0001';
  const a = await register('13800000001', password, '甲');
  ok(a, 201);
  const token = a.body.sessionToken;
  const li = await login('13800000001', password);
  ok(li, 200);
  ok(await h.api('GET', CURRENT, { headers: bearer(token) }), 200);
  const rows = (await h.pool.query('select phone, password_hash from accounts')).rows;
  assert.equal(rows.length, 1);
  assert.match(rows[0].password_hash, /^scrypt\$16384\$8\$1\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{86}==$/);
  const sessions = (await h.pool.query('select token_digest from sessions')).rows;
  assert.equal(sessions.length, 2);
  for (const s of sessions) assert.match(s.token_digest, /^[0-9a-f]{64}$/);
  // 摘要恰为令牌的 SHA-256；令牌与密码的明文在两张表里都找不到
  const { createHash } = await import('node:crypto');
  const digests = sessions.map(s => s.token_digest);
  assert.ok(digests.includes(createHash('sha256').update(token).digest('hex')));
  assert.ok(digests.includes(createHash('sha256').update(li.body.sessionToken).digest('hex')));
  const dumped = JSON.stringify((await h.pool.query('select * from accounts')).rows) + JSON.stringify((await h.pool.query('select * from sessions')).rows);
  assert.ok(!dumped.includes(password) && !dumped.includes(token) && !dumped.includes(li.body.sessionToken));
  // 响应：密码从不出现；令牌只在登录/注册/改密响应的 sessionToken 字段里出现一次
  assert.equal(li.text.split(password).length, 1);
  assert.equal(li.text.split(li.body.sessionToken).length, 2);
  assert.equal(li.text.split(token).length, 1, '登录响应不含注册时的令牌');
  // 日志：整个用例期间的服务端日志不含密码或任一令牌
  const log = logs.join('');
  assert.ok(log.includes('/accounts/login'), '日志确实收到了请求记录');
  for (const secret of [password, token, li.body.sessionToken]) assert.ok(!log.includes(secret), '日志不含密码或令牌明文');
});

test('AC-704 登录限流：同一手机号 10 分钟内 5 次失败后 429，即使密码正确；其他手机号与窗口过后不受影响', async () => {
  // A、C 已注册：首个账号 A 建家并添加 C，C 再注册（单家庭服务器上没有别的注册途径，DEC-031/032）
  const pa = 'mi-ma-0001', pc = 'mi-ma-0003';
  const admin = await freshAdmin(pa);
  ok(await addMember(admin.token, admin.familyId, '13800000003'), 201);
  const c = await register('13800000003', pc, '丙'); // 与 A 同一来源 IP：限流按手机号计数，IP 窗口（30 次）远未用尽
  ok(c, 201);
  const a = admin;
  for (let i = 0; i < 5; i++) {
    const r = await login('13800000001', 'wrong-pass-0001');
    ok(r, 401);
    assert.equal(r.body.code, 'UNAUTHENTICATED');
    assert.ok(!('sessionToken' in r.body) && !r.text.includes('wrong-pass-0001') && !r.text.includes(pa));
    assert.equal(r.headers['retry-after'], undefined);
  }
  const sixth = await login('13800000001', pa);
  ok(sixth, 429);
  assert.equal(sixth.body.code, 'RATE_LIMITED');
  assert.match(String(sixth.headers['retry-after']), /^\d+$/);
  assert.ok(Number(sixth.headers['retry-after']) >= 1 && Number(sixth.headers['retry-after']) <= 600);
  assert.ok(!('sessionToken' in sixth.body) && !sixth.text.includes(pa));
  const cOk = await login('13800000003', pc);
  ok(cOk, 200);
  const stillLimited = await login('+86 138-0000-0001', pa);
  ok(stillLimited, 429);
  assert.equal((await authCounts(h)).liveSessions, 3, 'A、C 各有注册时签发的一个会话，加 C 刚登录的一个；被限流的尝试不签发会话');
  h.advance(10 * 60_000 + 1);
  const recovered = await login('13800000001', pa);
  ok(recovered, 200);
  // IP 维度（DEC-034；反向代理写入的 X-Forwarded-For 首项即来源 IP）：同一来源 IP 10 分钟内累计 30 次失败后，
  // 哪怕这个手机号一次都没失败过也 429；换来源 IP 的同一手机号不受影响；窗口过后恢复
  const via = ip => ({ 'x-forwarded-for': ip });
  const wrongFrom = (phone, ip) => h.api('POST', LOGIN, { body: { phone, password: 'wrong-pass-ip-01' }, headers: via(ip) });
  let failures = 0;
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 5; j++) { // 每个手机号恰好 5 次：只触及手机号阈值，不越过
      const r = await wrongFrom(`1370000000${i}`, '203.0.113.7');
      ok(r, 401);
      failures++;
    }
  }
  assert.equal(failures, 30);
  const byIp = await wrongFrom('13700000009', '203.0.113.7');
  ok(byIp, 429);
  assert.equal(byIp.body.code, 'RATE_LIMITED');
  assert.ok(Number(byIp.headers['retry-after']) >= 1 && Number(byIp.headers['retry-after']) <= 600);
  ok(await wrongFrom('13700000009', '203.0.113.8'), 401, '另一个来源 IP 不受影响');
  assert.equal((await authCounts(h)).liveSessions, 4, '被限流的尝试不签发会话');
  h.advance(10 * 60_000 + 1);
  ok(await wrongFrom('13700000009', '203.0.113.7'), 401, '窗口过后恢复为普通的 401');
  const log = logs.slice(logs.findIndex(l => l.includes('/accounts/login'))).join('');
  assert.ok(!log.includes(pa) && !log.includes(pc) && !log.includes('wrong-pass-0001') && !log.includes('wrong-pass-ip-01'));
});

test('AC-705 登出只撤销当前会话；改密撤销全部会话并换发；当前密码错误 422 且不改密', async () => {
  const password = 'mi-ma-0001';
  await h.resetAll();
  const a = await register('13800000001', password, '甲');
  ok(a, 201);
  const t1 = a.body.sessionToken;
  const second = await login('13800000001', password);
  ok(second, 200);
  const t2 = second.body.sessionToken;
  assert.notEqual(t1, t2);
  assert.equal((await authCounts(h)).liveSessions, 2);
  const out = await h.api('DELETE', SESSION, { headers: bearer(t1) });
  ok(out, 200);
  assert.deepEqual(out.body, { ok: true });
  ok(await h.api('GET', CURRENT, { headers: bearer(t1) }), 401);
  ok(await h.api('GET', CURRENT, { headers: bearer(t2) }), 200);
  assert.equal((await authCounts(h)).liveSessions, 1);
  const wrong = await h.api('PUT', PASSWORD, { headers: bearer(t2), body: { currentPassword: 'wrong-pass-0001', newPassword: 'xin-mi-ma-0002' } });
  ok(wrong, 422);
  assert.equal(wrong.body.code, 'VALIDATION_FAILED');
  assert.deepEqual(wrong.body.violations, [{ field: 'currentPassword', reason: 'invalid' }]);
  assert.ok(!wrong.text.includes('wrong-pass-0001') && !wrong.text.includes('xin-mi-ma-0002'));
  ok(await h.api('GET', CURRENT, { headers: bearer(t2) }), 200);
  ok(await login('13800000001', password), 200); // 密码未变：此刻有效会话 2 个（t2 与这次登录）
  assert.equal((await authCounts(h)).liveSessions, 2);
  const changed = await h.api('PUT', PASSWORD, { headers: bearer(t2), body: { currentPassword: password, newPassword: 'xin-mi-ma-0002' } });
  ok(changed, 200);
  const t3 = changed.body.sessionToken;
  assert.match(t3, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(changed.body.account.mustChangePassword, false);
  assert.equal(changed.body.membership, null);
  assert.equal(changed.body.canCreateFamily, true);
  assert.ok(!changed.text.includes(password) && !changed.text.includes('xin-mi-ma-0002'));
  ok(await h.api('GET', CURRENT, { headers: bearer(t2) }), 401);
  ok(await h.api('GET', CURRENT, { headers: bearer(t3) }), 200);
  assert.equal((await authCounts(h)).liveSessions, 1, '改密前的会话（含发出本请求的会话）全部撤销，只剩新签发的');
  assert.equal((await authCounts(h)).sessions, 4, '撤销不删行：注册、两次登录、改密共 4 条会话记录');
  ok(await login('13800000001', password), 401);
  const fresh = await login('13800000001', 'xin-mi-ma-0002');
  ok(fresh, 200);
});

test('AC-706 邀请 → 注册 → 成员列表：待注册项随注册变为 member/active，令牌直接可用', async () => {
  const admin = await freshAdmin();
  const b = await addMember(admin.token, admin.familyId, '13900000002');
  ok(b, 201);
  const c = await addMember(admin.token, admin.familyId, '139 0000 0003');
  ok(c, 201);
  assert.equal(b.body.status, 'pending');
  assert.equal(b.body.familyId, admin.familyId);
  assert.equal(c.body.phone, '13900000003', '添加时归一化手机号');
  let list = await listMembers(admin.token)(admin.familyId);
  ok(list, 200);
  assert.deepEqual(list.body.items.map(i => i.status === 'pending' ? `pending:${i.phone}` : `${i.role}:${i.phone}`).sort(), ['admin:13800000001', 'pending:13900000002', 'pending:13900000003'].sort());
  const reg = await register('13900000002', 'mi-ma-0002', '乙');
  ok(reg, 201);
  assert.equal(reg.body.membership.familyId, admin.familyId);
  assert.equal(reg.body.membership.role, 'member');
  assert.equal(reg.body.membership.status, 'active');
  assert.equal(reg.body.canCreateFamily, false);
  assert.equal(reg.body.family.id, admin.familyId);
  const usable = await h.api('GET', patientsPath(admin.familyId), { headers: bearer(reg.body.sessionToken) });
  ok(usable, 200);
  list = await listMembers(admin.token)(admin.familyId);
  ok(list, 200);
  assert.deepEqual(list.body.items.map(i => i.status === 'pending' ? `pending:${i.phone}` : `${i.role}:${i.phone}`), ['admin:13800000001', 'member:13900000002', 'pending:13900000003']);
  const bMember = list.body.items[1];
  assert.equal(bMember.accountId, reg.body.account.id);
  assert.equal(bMember.displayName, '乙');
  // 未被添加的手机号此时仍不能注册（首个账号已存在、又不在待注册名单）
  const stranger = await register('13700000009', 'mi-ma-0009', '路人');
  ok(stranger, 403);
});

test('AC-707 成员管理只有管理员可用：普通成员 403 FORBIDDEN，非成员 404，且不产生任何变化', async () => {
  const admin = await freshAdmin();
  const m = await addAndRegister(admin, '13900000002', 'mi-ma-0002', '乙');
  // 非成员夹具账号 X：先发一个请求让它的账号与会话行落库（夹具账号没有手机号，不走登录），再拍快照
  ok(await h.api('GET', patientsPath('00000000-0000-4000-8000-000000000000'), { as: 'x-outsider' }), 404);
  const before = await authCounts(h);
  const hashesBefore = (await h.pool.query('select id, password_hash from accounts order by id')).rows;
  const calls = [
    token => h.api('GET', membersPath(admin.familyId), { headers: bearer(token) }),
    token => h.api('POST', membersPath(admin.familyId), { headers: { ...bearer(token), 'idempotency-key': key() }, body: { phone: '13900000004' } }),
    token => h.api('DELETE', memberPath(admin.familyId, m.account.id), { headers: bearer(token) }),
    token => h.api('PUT', memberPasswordPath(admin.familyId, admin.account.id), { headers: bearer(token), body: { newPassword: 'bei-zhong-zhi-01' } }),
  ];
  for (const call of calls) {
    const asMember = await call(m.token);
    ok(asMember, 403);
    assert.equal(asMember.body.code, 'FORBIDDEN');
    assert.deepEqual(Object.keys(asMember.body).sort(), ['code', 'message', 'requestId']);
    const asOutsider = await call(h.token('x-outsider'));
    ok(asOutsider, 404);
    assert.equal(asOutsider.body.code, 'NOT_FOUND');
    assert.ok(!asOutsider.text.includes(admin.familyId));
  }
  // 不带幂等键也一样先被 403/404 拦住（鉴权与资格先于字段与幂等键校验）
  ok(await h.api('POST', membersPath(admin.familyId), { headers: bearer(m.token), body: { phone: '13900000004' } }), 403);
  ok(await h.api('POST', membersPath(admin.familyId), { headers: bearer(h.token('x-outsider')), body: { phone: '13900000004' } }), 404);
  assert.deepEqual(await authCounts(h), before);
  assert.deepEqual((await h.pool.query('select id, password_hash from accounts order by id')).rows, hashesBefore, '密码哈希未变');
});

test('AC-708 移除成员：旧令牌 404、当前账号 membership=null；管理员不能移除自己；重新添加恢复资格', async () => {
  const admin = await freshAdmin();
  const m = await addAndRegister(admin, '13900000002', 'mi-ma-0002', '乙');
  const removed = await h.api('DELETE', memberPath(admin.familyId, m.account.id), { headers: bearer(admin.token) });
  ok(removed, 200);
  assert.deepEqual(removed.body.items.map(i => i.phone), ['13800000001']);
  ok(await h.api('GET', patientsPath(admin.familyId), { headers: bearer(m.token) }), 404);
  const cur = await h.api('GET', CURRENT, { headers: bearer(m.token) });
  ok(cur, 200);
  assert.equal(cur.body.membership, null);
  assert.equal(cur.body.family, null);
  assert.equal(cur.body.canCreateFamily, false);
  const self = await h.api('DELETE', memberPath(admin.familyId, admin.account.id), { headers: bearer(admin.token) });
  ok(self, 409);
  assert.equal(self.body.code, 'STATE_CONFLICT');
  const still = await listMembers(admin.token)(admin.familyId);
  assert.deepEqual(still.body.items.map(i => [i.phone, i.role, i.status]), [['13800000001', 'admin', 'active']]);
  // 重新添加已注册的手机号：直接恢复 member/active，不需要重新注册
  const again = await addMember(admin.token, admin.familyId, '13900000002');
  ok(again, 201);
  assert.equal(again.body.accountId, m.account.id);
  assert.equal(again.body.role, 'member');
  assert.equal(again.body.status, 'active');
  const list = await listMembers(admin.token)(admin.familyId);
  assert.deepEqual(list.body.items.map(i => [i.phone, i.role]), [['13800000001', 'admin'], ['13900000002', 'member']]);
  ok(await h.api('GET', patientsPath(admin.familyId), { headers: bearer(m.token) }), 200);
  // 移除待注册项：列表不再含它；再次添加得到新的待注册项
  const inv = await addMember(admin.token, admin.familyId, '13900000005');
  ok(inv, 201);
  const revokeInvite = await h.api('DELETE', memberPath(admin.familyId, inv.body.id), { headers: bearer(admin.token) });
  ok(revokeInvite, 200);
  assert.ok(!revokeInvite.body.items.some(i => i.phone === '13900000005'));
  ok(await register('13900000005', 'mi-ma-0005', '戊'), 403);
});

test('AC-709 管理员重置成员密码：旧会话立即 401；新密码登录后必须先改密才能访问业务操作', async () => {
  const admin = await freshAdmin();
  const m = await addAndRegister(admin, '13900000002', 'mi-ma-0002', '乙');
  ok(await h.api('GET', patientsPath(admin.familyId), { headers: bearer(m.token) }), 200);
  const reset = await h.api('PUT', memberPasswordPath(admin.familyId, m.account.id), { headers: bearer(admin.token), body: { newPassword: 'lin-shi-mi-ma' } });
  ok(reset, 200);
  assert.equal(reset.body.accountId, m.account.id);
  assert.ok(!('passwordHash' in reset.body) && !reset.text.includes('lin-shi-mi-ma'));
  ok(await h.api('GET', patientsPath(admin.familyId), { headers: bearer(m.token) }), 401);
  ok(await login('13900000002', 'mi-ma-0002'), 401);
  const relogin = await login('13900000002', 'lin-shi-mi-ma');
  ok(relogin, 200);
  assert.equal(relogin.body.account.mustChangePassword, true);
  const t = relogin.body.sessionToken;
  const gated = await h.api('GET', patientsPath(admin.familyId), { headers: bearer(t) });
  ok(gated, 403);
  assert.equal(gated.body.code, 'PASSWORD_CHANGE_REQUIRED');
  // 须改密期间只放行 getCurrentAccount / changePassword / logout
  ok(await h.api('GET', CURRENT, { headers: bearer(t) }), 200);
  ok(await h.api('GET', membersPath(admin.familyId), { headers: bearer(admin.token) }), 200);
  ok(await h.api('POST', membersPath(admin.familyId), { headers: bearer(t), 'idempotency-key': key(), body: { phone: '13900000006' } }), 403);
  const changed = await h.api('PUT', PASSWORD, { headers: bearer(t), body: { currentPassword: 'lin-shi-mi-ma', newPassword: 'wo-de-mi-ma-02' } });
  ok(changed, 200);
  assert.equal(changed.body.account.mustChangePassword, false);
  ok(await h.api('GET', patientsPath(admin.familyId), { headers: bearer(changed.body.sessionToken) }), 200);
  // 须改密期间 logout 是第三个放行的入口：登出 200、该令牌随即 401；登出不改变密码状态，再登录仍须改密
  ok(await h.api('PUT', memberPasswordPath(admin.familyId, m.account.id), { headers: bearer(admin.token), body: { newPassword: 'lin-shi-mi-ma-2' } }), 200);
  const relogin2 = await login('13900000002', 'lin-shi-mi-ma-2');
  ok(relogin2, 200);
  assert.equal(relogin2.body.account.mustChangePassword, true);
  const t2 = relogin2.body.sessionToken;
  ok(await h.api('DELETE', SESSION, { headers: bearer(t2) }), 200);
  ok(await h.api('DELETE', SESSION, { headers: bearer(t2) }), 401);
  const relogin3 = await login('13900000002', 'lin-shi-mi-ma-2');
  ok(relogin3, 200);
  assert.equal(relogin3.body.account.mustChangePassword, true);
  // 管理员对自己调用重置：422（本人改密走 changePassword）
  const self = await h.api('PUT', memberPasswordPath(admin.familyId, admin.account.id), { headers: bearer(admin.token), body: { newPassword: 'zi-ji-gai-0001' } });
  ok(self, 422);
  assert.deepEqual(self.body.violations, [{ field: 'accountId', reason: 'invalid' }]);
  ok(await login('13800000001', 'mi-ma-0001'), 200);
});

test('AC-710 已有家庭后：管理员、成员、被移除者创建家庭都是 409 STATE_CONFLICT', async () => {
  const admin = await freshAdmin();
  const m = await addAndRegister(admin, '13900000002', 'mi-ma-0002', '乙');
  ok(await h.api('DELETE', memberPath(admin.familyId, m.account.id), { headers: bearer(admin.token) }), 200);
  const r = await h.api('GET', CURRENT, { headers: bearer(m.token) });
  assert.equal(r.body.membership, null, 'R 当前没有有效资格');
  const before = await authCounts(h);
  const membershipsBefore = (await h.pool.query('select count(*)::int as n from memberships')).rows[0].n;
  for (const token of [admin.token, m.token, h.token('never-joined')]) {
    const res = await createFamily(token, '第二个家');
    ok(res, 409);
    assert.equal(res.body.code, 'STATE_CONFLICT');
    assert.equal(res.headers['idempotency-replayed'], undefined);
  }
  const after = await authCounts(h);
  assert.equal(after.families, 1);
  assert.equal(after.activeMembers, before.activeMembers);
  assert.equal((await h.pool.query('select count(*)::int as n from memberships')).rows[0].n, membershipsBefore);
  const memberships = (await h.pool.query('select account_id, role, status from memberships order by created_at')).rows;
  assert.deepEqual(memberships.map(x => [x.role, x.status]), [['admin', 'active'], ['member', 'removed']], '没有新的资格');
});

test('AC-711 注册输入：归一化后同一账号 403；非法手机号/密码/称呼 422 并带 violations；不回显密码', async () => {
  await h.resetAll();
  const a = await register('13800000000', 'mi-ma-0000', '甲');
  ok(a, 201);
  const before = await authCounts(h);
  const same = await register('+86 138-0000-0000', 'another-pass-1', '甲');
  ok(same, 403);
  assert.equal(same.body.code, 'REGISTRATION_CLOSED');
  for (const phone of ['12345', '23800000000', 'abc']) {
    const r = await register(phone, 'mi-ma-0001', '乙');
    ok(r, 422);
    assert.equal(r.body.code, 'VALIDATION_FAILED');
    assert.ok(r.body.violations.some(v => v.field === 'phone'), `${phone} 应报 phone`);
    assert.ok(!r.text.includes('mi-ma-0001'));
  }
  const bad = [
    ['mi-ma-0', 'out_of_range'], // 7 个字符
    ['x'.repeat(129), 'too_long'], // 129 个字符
    ['        ', 'invalid'], // 全空格
  ];
  for (const [password, reason] of bad) {
    const r = await register('13900000001', password, '乙');
    ok(r, 422);
    assert.ok(r.body.violations.some(v => v.field === 'password' && v.reason === reason), `${reason}: ${JSON.stringify(r.body.violations)}`);
    if (password.trim()) assert.ok(!r.text.includes(password), '不回显密码');
  }
  const blankName = await register('13900000001', 'mi-ma-0001', '   ');
  ok(blankName, 422);
  assert.ok(blankName.body.violations.some(v => v.field === 'displayName'));
  assert.ok(!blankName.text.includes('mi-ma-0001'));
  assert.deepEqual(await authCounts(h), before, '全都不建账号');
});

test('AC-712 同一手机号重复注册：第一次 201，其后串行与并发都是 403；账号数始终为 1', async () => {
  await h.resetAll();
  const first = await register('13800000001', 'mi-ma-0001', '甲');
  ok(first, 201);
  assert.match(first.body.sessionToken, /^[A-Za-z0-9_-]{43}$/);
  const second = await register('13800000001', 'mi-ma-0001', '甲');
  ok(second, 403);
  assert.equal(second.body.code, 'REGISTRATION_CLOSED');
  // 并发 3 次：连同前面的 1 次，这个手机号在限流窗口内累计 4 次失败，仍低于 DEC-034 的 5 次，所以随后的登录不受影响
  const concurrent = await Promise.all(Array.from({ length: 3 }, () => register('13800000001', 'mi-ma-0001', '甲')));
  for (const r of concurrent) {
    ok(r, 403);
    assert.equal(r.body.code, 'REGISTRATION_CLOSED');
  }
  assert.equal((await authCounts(h)).registered, 1);
  assert.equal((await authCounts(h)).accounts, 1);
  const li = await login('13800000001', 'mi-ma-0001');
  ok(li, 200);
  assert.equal(li.body.account.id, first.body.account.id);
  // 注册被拒与登录失败共用同一手机号的计数（DEC-034）：第 5 次失败仍是 403，之后这个手机号的登录与注册都 429
  ok(await register('13800000001', 'mi-ma-0001', '甲'), 403);
  ok(await register('13800000001', 'mi-ma-0001', '甲'), 429);
  const limited = await login('13800000001', 'mi-ma-0001');
  ok(limited, 429);
  assert.equal(limited.body.code, 'RATE_LIMITED');
  const limitedReg = await register('13800000001', 'mi-ma-0001', '甲');
  ok(limitedReg, 429);
  assert.equal((await authCounts(h)).accounts, 1);
});

test('AC-713 运维重置密码脚本：只输出「已重置」与手机号；旧会话全部失效；新密码登录后须改密', async () => {
  const admin = await freshAdmin();
  const other = await login('13800000001', 'mi-ma-0001');
  ok(other, 200);
  const script = join(here, '../../services/api/scripts/reset-password.mjs');
  const env = { ...process.env, DATABASE_URL: `postgres://postgres:test@127.0.0.1:${h.port}/slc001`, FH_LOG: '' };
  const run = (args, stdin) => {
    const r = spawnSync(process.execPath, [script, ...args], { env, input: stdin, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const r = run(['13800000001'], 'yun-wei-mi-ma-1\n');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trim(), '已重置 13800000001');
  assert.equal(r.err, '');
  assert.ok(!r.out.includes('yun-wei-mi-ma-1'));
  ok(await h.api('GET', CURRENT, { headers: bearer(admin.token) }), 401);
  ok(await h.api('GET', CURRENT, { headers: bearer(other.body.sessionToken) }), 401);
  ok(await login('13800000001', 'mi-ma-0001'), 401);
  const li = await login('13800000001', 'yun-wei-mi-ma-1');
  ok(li, 200);
  assert.equal(li.body.account.mustChangePassword, true);
  // 不存在的手机号：非零退出、不输出密码
  const missing = run(['13999999999'], 'whatever-pass-1\n');
  assert.notEqual(missing.code, 0);
  assert.ok(!missing.out.includes('whatever-pass-1') && !missing.err.includes('whatever-pass-1'));
});

test('AC-720 并发注册与并发建家：恰好一个账号、一个家庭、一个管理员资格', async () => {
  await h.resetAll();
  const pair = await Promise.all([register('13800000001', 'mi-ma-0001', '甲'), register('13900000002', 'mi-ma-0002', '乙')]);
  assert.deepEqual(pair.map(r => r.status).sort(), [201, 403]);
  assert.equal(pair.find(r => r.status === 403).body.code, 'REGISTRATION_CLOSED');
  const winner = pair.find(r => r.status === 201);
  assert.equal(winner.body.canCreateFamily, true);
  // 此时服务器上还没有家庭：两个没有资格的夹具账号（夹具会话）用不同的幂等键并发建家
  const race = await Promise.all(['c1', 'c2'].map(name => h.api('POST', '/families', { as: name, headers: { 'idempotency-key': key() }, body: { displayName: `家-${name}` } })));
  assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
  assert.equal(race.find(r => r.status === 409).body.code, 'STATE_CONFLICT');
  const c = await authCounts(h);
  assert.equal(c.registered, 1);
  assert.equal(c.accounts, 3, '一个注册账号 + 两个夹具账号');
  assert.equal(c.families, 1);
  assert.equal(c.activeMembers, 1);
  const admins = (await h.pool.query("select count(*)::int as n from memberships where role = 'admin' and status = 'active'")).rows[0].n;
  assert.equal(admins, 1);
});

test('AC-721 登录不区分账号是否存在：响应体（除 requestId）相同、耗时同级且都 ≥10ms、都不发令牌', async () => {
  await h.resetAll();
  const a = await register('13800000001', 'mi-ma-0001', '甲');
  ok(a, 201);
  const timed = async (phone, password) => {
    const t0 = process.hrtime.bigint();
    const r = await login(phone, password);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    return { r, ms };
  };
  const xs = [], as = [];
  for (let i = 0; i < 4; i++) {
    const x = await timed('13900000009', 'any-pass-0001');
    const b = await timed('13800000001', 'wrong-pass-0001');
    ok(x.r, 401);
    ok(b.r, 401);
    assert.deepEqual(stripRequestId(x.r), stripRequestId(b.r));
    assert.ok(!('sessionToken' in x.r.body) && !('sessionToken' in b.r.body));
    assert.ok(!x.r.text.includes('any-pass-0001') && !b.r.text.includes('wrong-pass-0001'));
    xs.push(x.ms);
    as.push(b.ms);
  }
  for (const ms of [...xs, ...as]) assert.ok(ms >= 10, `单次登录耗时 ${ms.toFixed(1)}ms 应 ≥10ms`);
  assert.ok(median(xs) >= median(as) / 2, `中位数：不存在 ${median(xs).toFixed(1)}ms，错误密码 ${median(as).toFixed(1)}ms`);
  assert.equal((await authCounts(h)).liveSessions, 1, '只有注册时签发的那一个会话');
});

// ---- 第三轮就绪审查 IR7R-04 补齐：有定义无用例的失败语义（AC-722 ~ AC-725） ----

test('AC-722 添加成员：已是成员、已在待注册名单、合计满 200 都是 409 STATE_CONFLICT；移除一项后恢复可添加', async () => {
  const admin = await freshAdmin();
  const b = await addAndRegister(admin, '13900000002', 'mi-ma-0002', '乙');
  const c = await addMember(admin.token, admin.familyId, '13900000003');
  ok(c, 201);
  assert.equal(c.body.status, 'pending');
  const before = await authCounts(h);
  for (const phone of ['13900000002', '13900000003']) {
    const again = await addMember(admin.token, admin.familyId, phone);
    ok(again, 409);
    assert.equal(again.body.code, 'STATE_CONFLICT');
    assert.ok(!again.text.includes(phone), '不回显请求正文');
  }
  assert.deepEqual(await authCounts(h), before, '409 不新增资格或待注册项');
  // 补到合计 200 条（管理员 + B + C + 197 个待注册项），再添加 D
  for (let i = 0; i < 197; i++) ok(await addMember(admin.token, admin.familyId, `137${String(10000000 + i)}`), 201);
  const full = await listMembers(admin.token)(admin.familyId);
  ok(full, 200);
  assert.equal(full.body.items.length, 200);
  const capped = await addMember(admin.token, admin.familyId, '13900000004');
  ok(capped, 409);
  assert.equal(capped.body.code, 'STATE_CONFLICT');
  assert.equal((await listMembers(admin.token)(admin.familyId)).body.items.length, 200, '仍是 200 条');
  // 移除一个待注册项后腾出名额：D 可添加
  const victim = full.body.items.at(-1);
  assert.equal(victim.status, 'pending');
  ok(await h.api('DELETE', memberPath(admin.familyId, victim.id), { headers: bearer(admin.token) }), 200);
  const d = await addMember(admin.token, admin.familyId, '13900000004');
  ok(d, 201);
  assert.equal(d.body.status, 'pending');
  assert.equal((await listMembers(admin.token)(admin.familyId)).body.items.length, 200);
  assert.ok(!('accountId' in d.body));
  // 并发添加（IR13I-01）：合计上限的判定是先数再加，必须串行化——腾出两个名额（198）后三个不同手机号并发添加，
  // 恰好两个 201、一个 409，合计仍是 200（去掉 addMember 事务内的咨询锁即三个都 201）
  const before3 = (await listMembers(admin.token)(admin.familyId)).body.items;
  for (const v of before3.filter(x => x.status === 'pending').slice(-2)) {
    ok(await h.api('DELETE', memberPath(admin.familyId, v.id), { headers: bearer(admin.token) }), 200);
  }
  assert.equal((await listMembers(admin.token)(admin.familyId)).body.items.length, 198);
  const race = await Promise.all(['13900000005', '13900000006', '13900000007'].map(phone =>
    h.api('POST', membersPath(admin.familyId), { headers: { ...bearer(admin.token), 'idempotency-key': key() }, body: { phone } })));
  assert.deepEqual(race.map(r => r.status).sort(), [201, 201, 409]);
  assert.equal(race.find(r => r.status === 409).body.code, 'STATE_CONFLICT');
  const after3 = (await listMembers(admin.token)(admin.familyId)).body.items;
  assert.equal(after3.length, 200, '并发添加不突破 DEC-038 的合计上限');
  assert.equal(new Set(after3.map(x => x.phone)).size, 200);
});

test('AC-723 成员管理的字段校验：管理员对自己重置密码 422 且一切不变；无效手机号添加成员 422、不产生待注册项', async () => {
  const admin = await freshAdmin();
  await addAndRegister(admin, '13900000002', 'mi-ma-0002', '乙');
  const hashesBefore = (await h.pool.query('select id, password_hash from accounts order by id')).rows;
  const sessionsBefore = (await authCounts(h)).liveSessions;
  const self = await h.api('PUT', memberPasswordPath(admin.familyId, admin.account.id), { headers: bearer(admin.token), body: { newPassword: 'zi-ji-gai-0001' } });
  ok(self, 422);
  assert.equal(self.body.code, 'VALIDATION_FAILED');
  assert.deepEqual(self.body.violations, [{ field: 'accountId', reason: 'invalid' }]);
  assert.ok(!self.text.includes('zi-ji-gai-0001'));
  const relogin = await login('13800000001', 'mi-ma-0001');
  ok(relogin, 200, '旧密码仍可登录');
  assert.equal(relogin.body.account.mustChangePassword, false);
  const current = await h.api('GET', CURRENT, { headers: bearer(admin.token) });
  ok(current, 200, '当前令牌仍可用');
  assert.equal(current.body.account.mustChangePassword, false);
  assert.deepEqual((await h.pool.query('select id, password_hash from accounts order by id')).rows, hashesBefore, '密码哈希未变');
  assert.equal((await authCounts(h)).liveSessions, sessionsBefore + 1, '只多出重新登录签发的那一个会话');
  const invitesBefore = (await authCounts(h)).invites;
  for (const phone of ['12345', 'abc', '1'.repeat(41)]) {
    const bad = await addMember(admin.token, admin.familyId, phone);
    ok(bad, 422);
    assert.equal(bad.body.code, 'VALIDATION_FAILED');
    assert.equal(bad.body.violations[0].field, 'phone');
    assert.ok(!('id' in bad.body));
  }
  assert.equal((await authCounts(h)).invites, invitesBefore, '不产生待注册项');
});

test('AC-724 登录的字段校验：无效手机号或密码 422 并带 violations、不回显密码、不计入限流；错误密码仍是 401', async () => {
  await h.resetAll();
  const a = await register('13800000001', 'mi-ma-0001', '甲');
  ok(a, 201);
  const attempts = [
    () => login('12345', 'mi-ma-0001'), () => login('abc', 'mi-ma-0001'), () => login('13800000001', ''),
  ];
  for (let round = 0; round < 2; round++) {
    for (const attempt of attempts) {
      const r = await attempt();
      ok(r, 422);
      assert.equal(r.body.code, 'VALIDATION_FAILED');
      assert.ok(Array.isArray(r.body.violations) && r.body.violations.length >= 1);
      assert.ok(!('sessionToken' in r.body) && !r.text.includes('mi-ma-0001'), '不回显密码');
    }
  }
  const wrong = await login('13800000001', 'wrong-pass-0001');
  ok(wrong, 401, '422 不计入限流：第 7 次尝试仍是 401 而不是 429');
  assert.equal(wrong.body.code, 'UNAUTHENTICATED');
  ok(await login('13800000001', 'mi-ma-0001'), 200);
  assert.equal((await authCounts(h)).liveSessions, 2, '只有注册与最后那次成功登录签发的两个会话');
});

test('AC-725 重复登出：第一次 200、第二次 401；另一台设备的会话不受影响', async () => {
  const first = await freshAdmin();
  const second = await login('13800000001', first.password);
  ok(second, 200);
  const t1 = first.token, t2 = second.body.sessionToken;
  ok(await h.api('DELETE', SESSION, { headers: bearer(t1) }), 200);
  ok(await h.api('DELETE', SESSION, { headers: bearer(t1) }), 401);
  ok(await h.api('GET', CURRENT, { headers: bearer(t1) }), 401);
  ok(await h.api('GET', CURRENT, { headers: bearer(t2) }), 200);
  assert.equal((await authCounts(h)).liveSessions, 1, '只剩 T2');
});
