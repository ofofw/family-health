// SLC-001 集成测试：AC-001 ~ AC-014，逐条对应 specs/acceptance.json。
// 身份与数据库状态由夹具构造；这是服务端集成层证据，不是真实登录或真机验收。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { startHarness, key, seedFamily, revoke, counts, familiesPath, patientsPath, patientPath, CURSOR_SECRET } from './harness.mjs';
import { encodeCursor } from '../../services/api/dist/cursor.js';
import { validateResponse } from '../../services/api/dist/contract.js';

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h?.stop();
});

const ok = (res, status) => assert.equal(res.status, status, res.ctx + ' ' + res.text);

test('AC-001 家庭与管理员同事务：201 且家庭与当前账号 active/admin 资格同时可见', async () => {
  const me = h.account('ac1-me');
  const before = await counts(h);
  const res = await h.api('POST', '/families', { as: 'ac1-me', headers: { 'idempotency-key': key() }, body: { displayName: '我们的家' } });
  ok(res, 201);
  assert.equal(res.headers['idempotency-replayed'], 'false');
  const fam = res.body.family;
  assert.equal(fam.displayName, '我们的家');
  assert.equal(fam.version, 1);
  const m = res.body.currentMembership;
  assert.equal(m.familyId, fam.id);
  assert.equal(m.accountId, me);
  assert.equal(m.role, 'admin');
  assert.equal(m.status, 'active');
  const rows = (await h.pool.query('select role, status from memberships where family_id = $1', [fam.id])).rows;
  assert.deepEqual(rows, [{ role: 'admin', status: 'active' }]);
  const after = await counts(h);
  assert.deepEqual(after, { ...before, families: before.families + 1, memberships: before.memberships + 1, idem: before.idem + 1 });
  // 新账号此前无家庭：库中该账号的家庭资格仅此一条
  const mine = (await h.pool.query('select count(*)::int as n from memberships where account_id = $1', [me])).rows[0].n;
  assert.equal(mine, 1);
});

test('AC-002 缺失或失效身份：任何操作 401、不写数据、不回显其他家庭信息', async () => {
  const { familyId, patientIds } = await seedFamily(h, { members: ['ac2-owner'], patients: [{ displayName: '别人家的患者' }] });
  const before = await counts(h);
  const badTokens = [undefined, 'Bearer nope', 'Bearer revoked.ac2-owner', 'Bearer ', 'Basic abc', 'Bearer ok.ghost', 'bearer ok.ac2-owner', 'Bearer ok.ac2-owner extra', 'Bearer ok:ac2-owner'];
  const calls = [
    ['POST', '/families', { 'idempotency-key': key() }, { displayName: 'x' }],
    ['POST', patientsPath(familyId), { 'idempotency-key': key() }, { displayName: 'x' }],
    ['GET', patientsPath(familyId), {}, undefined],
    ['GET', patientPath(familyId, patientIds[0]), {}, undefined],
  ];
  for (const [method, url, headers, body] of calls) {
    for (const tok of badTokens) {
      const res = await h.api(method, url, { headers: { ...headers, ...(tok === undefined ? {} : { authorization: tok }), 'x-account-id': h.account('ac2-owner') }, body });
      ok(res, 401);
      assert.equal(res.body.code, 'UNAUTHENTICATED');
      assert.equal(res.headers['www-authenticate'], 'Bearer');
      assert.deepEqual(Object.keys(res.body).sort(), ['code', 'message', 'requestId']);
      assert.ok(!res.text.includes(familyId) && !res.text.includes(patientIds[0]));
    }
  }
  assert.deepEqual(await counts(h), before);
});

test('AC-003 患者不依赖账号：普通成员仅提供称呼即可创建并读取；同名不合并不', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac3-member'] });
  const r1 = await h.api('POST', patientsPath(familyId), { as: 'ac3-member', headers: { 'idempotency-key': key() }, body: { displayName: '小禾' } });
  ok(r1, 201);
  const p1 = r1.body;
  assert.equal(p1.familyId, familyId);
  assert.equal(p1.displayName, '小禾');
  assert.equal(p1.version, 1);
  assert.ok(!('birthDate' in p1), '未提供 birthDate 则不出现该键');
  assert.ok(!('accountId' in p1) && !('phone' in p1) && !('owner' in p1));
  const g = await h.api('GET', patientPath(familyId, p1.id), { as: 'ac3-member' });
  ok(g, 200);
  assert.deepEqual(g.body, p1);
  const r2 = await h.api('POST', patientsPath(familyId), { as: 'ac3-member', headers: { 'idempotency-key': key() }, body: { displayName: '小禾', birthDate: '2019-05-20' } });
  ok(r2, 201);
  assert.notEqual(r2.body.id, p1.id, '同名患者是两个独立档案');
  assert.equal((await h.pool.query('select count(*)::int as n from patients where family_id = $1', [familyId])).rows[0].n, 2);
});

test('AC-004 隔离列表与空列表：全部 items 属路径家庭；空家庭为空数组与 null 游标', async () => {
  const a = await seedFamily(h, { members: ['ac4-a'], patients: [{ displayName: 'A1' }, { displayName: 'A2' }, { displayName: 'A3' }, { displayName: 'A4' }, { displayName: 'A5' }] });
  const b = await seedFamily(h, { members: ['ac4-b'], patients: [{ displayName: 'B1' }] });
  const first = await h.api('GET', patientsPath(a.familyId), { as: 'ac4-a', query: { pageSize: '2' } });
  ok(first, 200);
  assert.equal(first.body.items.length, 2);
  assert.ok(first.body.items.every(i => i.familyId === a.familyId));
  assert.ok(first.body.nextCursor);
  // 逐页走完：每页都属于路径家庭，合并后不重不漏、恰为该家庭的 5 个患者
  const all = [...first.body.items.map(i => i.id)];
  let cursor = first.body.nextCursor;
  for (let pages = 0; cursor; pages++) {
    assert.ok(pages < 5, '翻页必须终止');
    const page = await h.api('GET', patientsPath(a.familyId), { as: 'ac4-a', query: { pageSize: '2', cursor } });
    ok(page, 200);
    assert.ok(page.body.items.length >= 1 && page.body.items.length <= 2, '每页 1~2 条');
    assert.ok(page.body.items.every(i => i.familyId === a.familyId));
    all.push(...page.body.items.map(i => i.id));
    cursor = page.body.nextCursor;
  }
  assert.equal(all.length, 5);
  assert.equal(new Set(all).size, 5);
  assert.deepEqual(all.sort(), [...a.patientIds].sort());
  // pageSize 边界：越界或非整数 → 422，且不返回任何条目
  for (const [pageSize, reason] of [['0', 'out_of_range'], ['101', 'out_of_range'], ['abc', 'invalid'], ['1.5', 'invalid']]) {
    const bad = await h.api('GET', patientsPath(a.familyId), { as: 'ac4-a', query: { pageSize } });
    ok(bad, 422);
    assert.deepEqual(bad.body.violations, [{ field: 'pageSize', reason }]);
  }
  const dup = await h.api('GET', `${patientsPath(a.familyId)}?pageSize=2&pageSize=3`, { as: 'ac4-a' });
  ok(dup, 422);
  assert.deepEqual(dup.body.violations, [{ field: 'pageSize', reason: 'invalid' }]);
  const empty = await h.api('GET', patientsPath(b.familyId), { as: 'ac4-b', query: { pageSize: '50' } });
  ok(empty, 200);
  assert.deepEqual(empty.body, { items: [{ familyId: b.familyId, id: b.patientIds[0], displayName: 'B1', version: 1, createdAt: empty.body.items[0].createdAt }], nextCursor: null });
  const trulyEmpty = await seedFamily(h, { members: ['ac4-c'] });
  const e2 = await h.api('GET', patientsPath(trulyEmpty.familyId), { as: 'ac4-c' });
  ok(e2, 200);
  assert.deepEqual(e2.body, { items: [], nextCursor: null });
});

test('AC-005 跨家庭路径和混搭 ID：统一 404，与不存在对象不可区分，无写入', async () => {
  const a = await seedFamily(h, { members: ['ac5-ab', 'ac5-onlya'] });
  const b = await seedFamily(h, { members: ['ac5-ab', 'ac5-onlyb'], patients: [{ displayName: 'B 家患者' }] });
  const before = await counts(h);
  const ghostFamily = randomUUID();
  const ghostPatient = randomUUID();
  const cases = [
    ['GET', patientPath(a.familyId, b.patientIds[0]), 'ac5-ab'], // A 路径 + B 患者（同时属于 A/B 的账号）
    ['GET', patientPath(a.familyId, b.patientIds[0]), 'ac5-onlya'],
    ['GET', patientPath(b.familyId, ghostPatient), 'ac5-onlya'], // 无资格家庭
    ['GET', patientsPath(b.familyId), 'ac5-onlya'],
    ['POST', patientsPath(b.familyId), 'ac5-onlya'],
    ['GET', patientPath(ghostFamily, b.patientIds[0]), 'ac5-onlya'],
    ['GET', patientPath('not-a-uuid', b.patientIds[0]), 'ac5-ab'],
    ['GET', patientPath(a.familyId, 'not-a-uuid'), 'ac5-ab'],
  ];
  const shapes = new Set();
  for (const [method, url, as] of cases) {
    const res = await h.api(method, url, { as, headers: { 'idempotency-key': key() }, body: { displayName: '越权写入' } });
    ok(res, 404);
    assert.equal(res.body.code, 'NOT_FOUND');
    assert.ok(!res.text.includes(b.familyId) && !res.text.includes(b.patientIds[0]) && !res.text.includes('B 家患者'));
    shapes.add(JSON.stringify({ ...res.body, requestId: '' }));
  }
  assert.equal(shapes.size, 1, '所有 404 响应除 requestId 外完全一致');
  assert.deepEqual(await counts(h), before);
});

test('AC-006 资格撤销优先于重放：同键重放与再次读写均 404，不回放缓存', async () => {
  // createFamily 重放验证所创建家庭资格；经接口建家要求「还没有家庭且调用者没有资格」（DEC-030、DEC-032）
  await h.resetWorld();
  const k1 = key();
  const created = await h.api('POST', '/families', { as: 'ac6-me', headers: { 'idempotency-key': k1 }, body: { displayName: '被撤销的家' } });
  ok(created, 201);
  const familyId = created.body.family.id;
  const p = await h.api('POST', patientsPath(familyId), { as: 'ac6-me', headers: { 'idempotency-key': key() }, body: { displayName: '家里的患者' } });
  ok(p, 201);
  const k2 = key();
  const p2 = await h.api('POST', patientsPath(familyId), { as: 'ac6-me', headers: { 'idempotency-key': k2 }, body: { displayName: '第二位' } });
  ok(p2, 201);
  await revoke(h, familyId, h.account('ac6-me'));
  const before = await counts(h);
  const replayFamily = await h.api('POST', '/families', { as: 'ac6-me', headers: { 'idempotency-key': k1 }, body: { displayName: '被撤销的家' } });
  ok(replayFamily, 404);
  assert.equal(replayFamily.headers['idempotency-replayed'], undefined);
  assert.ok(!replayFamily.text.includes(familyId));
  const replayPatient = await h.api('POST', patientsPath(familyId), { as: 'ac6-me', headers: { 'idempotency-key': k2 }, body: { displayName: '第二位' } });
  ok(replayPatient, 404);
  assert.ok(!replayPatient.text.includes(p2.body.id));
  ok(await h.api('GET', patientsPath(familyId), { as: 'ac6-me' }), 404);
  ok(await h.api('GET', patientPath(familyId, p.body.id), { as: 'ac6-me' }), 404);
  ok(await h.api('POST', patientsPath(familyId), { as: 'ac6-me', headers: { 'idempotency-key': key() }, body: { displayName: '新人' } }), 404);
  assert.deepEqual(await counts(h), before);
});

test('AC-007 同键同载荷重放：201 原对象与原响应，数量不增加，授权重新验证', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac7-me'] });
  const k = key();
  const body = { displayName: '可重放', birthDate: '2020-01-02' };
  const first = await h.api('POST', patientsPath(familyId), { as: 'ac7-me', headers: { 'idempotency-key': k }, body });
  ok(first, 201);
  assert.equal(first.headers['idempotency-replayed'], 'false');
  const before = await counts(h);
  const replay = await h.api('POST', patientsPath(familyId), { as: 'ac7-me', headers: { 'idempotency-key': k }, body });
  ok(replay, 201);
  assert.equal(replay.headers['idempotency-replayed'], 'true');
  assert.deepEqual(replay.body, first.body);
  assert.deepEqual(await counts(h), before, '患者重放不新增任何对象');
  // 键顺序不同的同一载荷视为同一载荷（规范化指纹）
  const reordered = await h.api('POST', patientsPath(familyId), { as: 'ac7-me', headers: { 'idempotency-key': k }, raw: JSON.stringify({ birthDate: '2020-01-02', displayName: '可重放' }) });
  ok(reordered, 201);
  assert.equal(reordered.headers['idempotency-replayed'], 'true');
  assert.deepEqual(reordered.body, first.body);
  assert.deepEqual(await counts(h), before, '键序不同的重放同样不新增对象');
  // createFamily 同理（先清空上面种子家庭：单家庭服务器里建家要求还没有家庭、调用者没有资格）
  await h.resetWorld();
  const fk = key();
  const f1 = await h.api('POST', '/families', { as: 'ac7-me', headers: { 'idempotency-key': fk }, body: { displayName: '重放的家' } });
  ok(f1, 201);
  const beforeFamily = await counts(h);
  const f2 = await h.api('POST', '/families', { as: 'ac7-me', headers: { 'idempotency-key': fk }, body: { displayName: '重放的家' } });
  ok(f2, 201);
  assert.equal(f2.headers['idempotency-replayed'], 'true');
  assert.deepEqual(f2.body, f1.body);
  assert.deepEqual(await counts(h), beforeFamily);
});

test('AC-008 同键不同载荷：409 IDEMPOTENCY_CONFLICT，原对象不变', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac8-me'] });
  const k = key();
  const first = await h.api('POST', patientsPath(familyId), { as: 'ac8-me', headers: { 'idempotency-key': k }, body: { displayName: '原名' } });
  ok(first, 201);
  const before = await counts(h);
  const conflict = await h.api('POST', patientsPath(familyId), { as: 'ac8-me', headers: { 'idempotency-key': k }, body: { displayName: '另一个名字' } });
  ok(conflict, 409);
  assert.equal(conflict.body.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(conflict.headers['retry-after'], undefined);
  assert.equal(conflict.headers['idempotency-replayed'], undefined);
  const still = await h.api('GET', patientPath(familyId, first.body.id), { as: 'ac8-me' });
  assert.equal(still.body.displayName, '原名');
  // 同键 + 不同且不合法的载荷：字段校验先行 422
  const invalid = await h.api('POST', patientsPath(familyId), { as: 'ac8-me', headers: { 'idempotency-key': k }, body: { displayName: '   ' } });
  ok(invalid, 422);
  await h.resetWorld();
  const fk = key();
  ok(await h.api('POST', '/families', { as: 'ac8-me', headers: { 'idempotency-key': fk }, body: { displayName: '家' } }), 201);
  const beforeFamily = await counts(h);
  const fConflict = await h.api('POST', '/families', { as: 'ac8-me', headers: { 'idempotency-key': fk }, body: { displayName: '另一个家' } });
  ok(fConflict, 409);
  assert.equal(fConflict.body.code, 'IDEMPOTENCY_CONFLICT');
  assert.deepEqual(await counts(h), beforeFamily);
});

test('AC-009 游标不能跨上下文：他人/篡改/页大小不一致 → 422；无家庭权限先 404', async () => {
  const a = await seedFamily(h, { members: ['ac9-a', 'ac9-c'], patients: [{ displayName: 'A1' }, { displayName: 'A2' }, { displayName: 'A3' }] });
  const b = await seedFamily(h, { members: ['ac9-b'], patients: [{ displayName: 'B1' }, { displayName: 'B2' }, { displayName: 'B3' }] });
  const firstB = await h.api('GET', patientsPath(b.familyId), { as: 'ac9-b', query: { pageSize: '1' } });
  const cursorB = firstB.body.nextCursor;
  assert.ok(cursorB);
  const before = await counts(h);
  // B 的游标用于 A 的列表（A 账号有 A 权限）→ 授权后 422，不返回 B 内容或数量
  const cross = await h.api('GET', patientsPath(a.familyId), { as: 'ac9-a', query: { pageSize: '1', cursor: cursorB } });
  ok(cross, 422);
  assert.equal(cross.body.code, 'VALIDATION_FAILED');
  assert.deepEqual(cross.body.violations, [{ field: 'cursor', reason: 'invalid' }]);
  assert.ok(!cross.text.includes('B1') && !('items' in cross.body));
  // 被篡改：改载荷（把 familyId 换成别的）、改签名中间字符、以及非规范 base64url（末字符低 2 位变化但解码相同）
  const [payload, sig] = cursorB.split('.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  decoded.familyId = a.familyId;
  const forgedPayload = Buffer.from(JSON.stringify(decoded), 'utf8').toString('base64url') + '.' + sig;
  const sigMid = sig.slice(0, 20) + (sig[20] === 'A' ? 'B' : 'A') + sig.slice(21);
  const nonCanonical = payload + '.' + sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : sig.endsWith('B') ? 'A' : 'A');
  for (const tampered of [forgedPayload, payload + '.' + sigMid, nonCanonical, payload + '.', '.' + sig, payload]) {
    const t = await h.api('GET', patientsPath(b.familyId), { as: 'ac9-b', query: { pageSize: '1', cursor: tampered } });
    ok(t, 422);
    assert.deepEqual(t.body.violations, [{ field: 'cursor', reason: 'invalid' }]);
  }
  for (const junk of ['garbage', 'a.b', '', 'x'.repeat(5000)]) {
    const j = await h.api('GET', patientsPath(b.familyId), { as: 'ac9-b', query: { cursor: junk } });
    ok(j, 422);
    assert.deepEqual(j.body.violations, [{ field: 'cursor', reason: 'invalid' }]);
  }
  // 无 A 权限的 B 账号把 B 游标用于 B 路径是合法的；用于 A 路径 → 先 404
  ok(await h.api('GET', patientsPath(a.familyId), { as: 'ac9-b', query: { cursor: cursorB } }), 404);
  // 同家庭的另一个成员账号（C 也是 A 成员）不能复用 A 账号的游标
  const firstA = await h.api('GET', patientsPath(a.familyId), { as: 'ac9-a', query: { pageSize: '1' } });
  ok(await h.api('GET', patientsPath(a.familyId), { as: 'ac9-c', query: { pageSize: '1', cursor: firstA.body.nextCursor } }), 422);
  // 页大小与游标不一致
  ok(await h.api('GET', patientsPath(a.familyId), { as: 'ac9-a', query: { pageSize: '2', cursor: firstA.body.nextCursor } }), 422);
  // 过期：签名有效但 exp 已过（用签发密钥重签，篡改类用例无法构造这种载荷）→ 422，与篡改同样处理
  const last = firstA.body.items[0];
  const expired = encodeCursor(CURSOR_SECRET, { v: 1, accountId: h.account('ac9-a'), familyId: a.familyId, pageSize: 1, upperBound: new Date().toISOString(), last: { createdAt: last.createdAt, id: last.id }, exp: Date.now() - 1000 });
  const exp = await h.api('GET', patientsPath(a.familyId), { as: 'ac9-a', query: { pageSize: '1', cursor: expired } });
  ok(exp, 422);
  assert.deepEqual(exp.body.violations, [{ field: 'cursor', reason: 'invalid' }]);
  assert.ok(!('items' in exp.body));
  // 同一载荷未过期则 200（证明上面确实是因过期而非载荷构造错误）
  const live = encodeCursor(CURSOR_SECRET, { v: 1, accountId: h.account('ac9-a'), familyId: a.familyId, pageSize: 1, upperBound: new Date().toISOString(), last: { createdAt: last.createdAt, id: last.id }, exp: Date.now() + 60_000 });
  ok(await h.api('GET', patientsPath(a.familyId), { as: 'ac9-a', query: { pageSize: '1', cursor: live } }), 200);
  // 篡改 cursor 与 pageSize 非法同时出现：聚合为一次 422
  const both = await h.api('GET', patientsPath(a.familyId), { as: 'ac9-a', query: { pageSize: '0', cursor: 'bad' } });
  ok(both, 422);
  assert.deepEqual(both.body.violations, [{ field: 'pageSize', reason: 'out_of_range' }, { field: 'cursor', reason: 'invalid' }]);
  assert.deepEqual(await counts(h), before);
});

test('AC-010 请求字段不能提升权限：未知只读字段/非法日期/空白称呼 → 422；格式错误 JSON → 400', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac10-me'] });
  const before = await counts(h);
  const post = body => h.api('POST', patientsPath(familyId), { as: 'ac10-me', headers: { 'idempotency-key': key() }, body });
  const priv = await post({ displayName: '越权', accountId: randomUUID(), role: 'admin', familyId: randomUUID(), status: 'active', id: randomUUID(), version: 5, createdAt: '2020-01-01T00:00:00Z' });
  ok(priv, 422);
  assert.equal(priv.body.code, 'VALIDATION_FAILED');
  const fields = priv.body.violations.map(v => v.field).sort();
  assert.deepEqual(fields, ['accountId', 'createdAt', 'familyId', 'id', 'role', 'status', 'version']);
  assert.ok(priv.body.violations.every(v => v.reason === 'unknown_field'));
  const blank = await post({ displayName: '   \n\t ' });
  ok(blank, 422);
  assert.equal(blank.body.violations[0].field, 'displayName');
  const future = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  for (const birthDate of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-02-30T00:00:00Z', future, '', null, 20260230, '2026-2-3']) {
    const bad = await post({ displayName: '坏日期', birthDate });
    ok(bad, 422);
    assert.deepEqual(bad.body.violations, [{ field: 'birthDate', reason: 'invalid' }], `birthDate=${String(birthDate)}`);
  }
  const missing = await post({});
  ok(missing, 422);
  assert.deepEqual(missing.body.violations, [{ field: 'displayName', reason: 'required' }]);
  const famUnknown = await h.api('POST', '/families', { as: 'ac10-me', headers: { 'idempotency-key': key() }, body: { displayName: '家', accountId: randomUUID() } });
  ok(famUnknown, 422);
  assert.deepEqual(famUnknown.body.violations, [{ field: 'accountId', reason: 'unknown_field' }]);
  // 缺幂等键 + 未知字段：一次 422 聚合
  const noKey = await h.api('POST', '/families', { as: 'ac10-me', body: { displayName: '家', role: 'admin' } });
  ok(noKey, 422);
  assert.deepEqual(noKey.body.violations, [{ field: 'Idempotency-Key', reason: 'required' }, { field: 'role', reason: 'unknown_field' }]);
  // 幂等键格式
  for (const [k, reason] of [['short', 'out_of_range'], ['bad~key~with~symbols~here', 'invalid'], ['a'.repeat(129), 'too_long']]) {
    const badKey = await h.api('POST', '/families', { as: 'ac10-me', headers: { 'idempotency-key': k }, body: { displayName: '家' } });
    ok(badKey, 422);
    assert.deepEqual(badKey.body.violations, [{ field: 'Idempotency-Key', reason }]);
  }
  // 无法解析的 JSON（语法错误、空文档）→ 400，不回显请求体；鉴权仍先行
  const secret = 'SECRET-' + randomUUID();
  for (const raw of [`{"displayName": "${secret}",,}`, `{displayName: "${secret}"}`, `{"displayName": "${secret}"`, '', '{"displayName": "a", }']) {
    const bad = await h.api('POST', '/families', { as: 'ac10-me', headers: { 'idempotency-key': key() }, raw });
    ok(bad, 400);
    assert.equal(bad.body.code, 'BAD_REQUEST');
    assert.deepEqual(Object.keys(bad.body).sort(), ['code', 'message', 'requestId']);
    assert.ok(!bad.text.includes(secret));
  }
  // 合法 JSON 但不是对象（字符串/数组/null）→ 422 body invalid
  for (const raw of [`"${secret}"`, '["小禾"]', 'null', '42']) {
    const notObject = await h.api('POST', '/families', { as: 'ac10-me', headers: { 'idempotency-key': key() }, raw });
    ok(notObject, 422);
    assert.deepEqual(notObject.body.violations, [{ field: 'body', reason: 'invalid' }]);
    assert.ok(!notObject.text.includes(secret));
  }
  const badNoAuth = await h.api('POST', '/families', { headers: { 'idempotency-key': key() }, raw: '{"displayName": ' });
  ok(badNoAuth, 401);
  // 路由层错误（畸形 URL、路径参数超长）发生在任何钩子之前：仍鉴权先行（401），其余 400 BAD_REQUEST；
  // Error 契约体与必备头齐全，响应不回显路径（IR3-01 / IR8I-01）
  const secretPath = `SECRET-${randomUUID()}`;
  for (const [url, as, status] of [[`/families/%zz${secretPath}`, undefined, 401], [`/families/%zz${secretPath}`, 'ac10-me', 400], [`/families/${secretPath}${'a'.repeat(60000)}`, 'ac10-me', 400]]) {
    const res = await h.app.inject({ method: 'GET', url, headers: as ? { authorization: `Bearer ${h.token(as)}` } : {} });
    const ctx = `${url.slice(0, 17)}… → ${res.statusCode}`;
    assert.equal(res.statusCode, status, ctx + ' ' + res.body);
    const body = res.json();
    assert.deepEqual(Object.keys(body).sort(), ['code', 'message', 'requestId'], ctx);
    assert.equal(body.code, status === 401 ? 'UNAUTHENTICATED' : 'BAD_REQUEST', ctx);
    assert.equal(validateResponse('createFamily', status, body), null, `响应不符合契约 ${ctx}`);
    assert.equal(res.headers['cache-control'], 'no-store', ctx);
    assert.ok(res.headers['x-request-id'], ctx);
    if (status === 401) assert.ok(res.headers['www-authenticate'], ctx);
    assert.ok(!res.body.includes(secretPath), '不回显路径 ' + ctx);
  }
  assert.deepEqual(await counts(h), before);
});

test('请求体解析口径：非 JSON 类型的 Content-Type 只要请求体是合法 JSON 就按 JSON 解析；语法错误 400、非对象 422、空体按无请求体 400', async () => {
  // app.ts 统一解析器的声明意图（CHG-008 钉住 IR4-04 / IR10I-01）：契约只有 400/401/404/409/422/503，不因 Content-Type 另立状态码
  const { familyId } = await seedFamily(h, { members: ['ct-me'] });
  const post = (bytes, contentType) => h.api('POST', patientsPath(familyId), { as: 'ct-me', headers: { 'idempotency-key': key() }, bytes, contentType });
  const created = await post(Buffer.from(JSON.stringify({ displayName: '文本类型的 JSON' })), 'text/plain');
  ok(created, 201);
  assert.equal(created.headers['idempotency-replayed'], 'false');
  const read = await h.api('GET', patientPath(familyId, created.body.id), { as: 'ct-me' });
  ok(read, 200);
  assert.equal(read.body.displayName, '文本类型的 JSON');
  for (const contentType of ['text/plain', 'application/x-www-form-urlencoded']) {
    const ctx = `Content-Type: ${contentType}`;
    const broken = await post(Buffer.from('{"displayName": '), contentType);
    ok(broken, 400);
    assert.equal(broken.body.code, 'BAD_REQUEST', ctx);
    const notObject = await post(Buffer.from('"小禾"'), contentType);
    ok(notObject, 422);
    assert.deepEqual(notObject.body.violations, [{ field: 'body', reason: 'invalid' }], ctx);
    const empty = await post(Buffer.alloc(0), contentType);
    ok(empty, 400);
    assert.equal(empty.body.code, 'BAD_REQUEST', ctx);
  }
});

test('AC-011 幂等并发：同键同载荷同时请求最终只有一个对象', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac11-me'] });
  const k = key();
  const body = { displayName: '并发创建', birthDate: '2021-03-04' };
  const fire = () => h.api('POST', patientsPath(familyId), { as: 'ac11-me', headers: { 'idempotency-key': k }, body });
  const round1 = await Promise.all(Array.from({ length: 10 }, fire));
  const fresh = round1.filter(r => r.status === 201 && r.headers['idempotency-replayed'] === 'false');
  const replayed = round1.filter(r => r.status === 201 && r.headers['idempotency-replayed'] === 'true');
  const inProgress = round1.filter(r => r.status === 409);
  assert.equal(fresh.length, 1, '恰有一次真正创建');
  for (const r of inProgress) {
    assert.equal(r.body.code, 'IDEMPOTENCY_IN_PROGRESS');
    assert.ok(/^\d+$/.test(r.headers['retry-after']), '处理中响应带 Retry-After');
    assert.ok(!('id' in r.body));
  }
  assert.equal(fresh.length + replayed.length + inProgress.length, 10);
  const freshIds = new Set([...fresh, ...replayed].map(r => r.body.id));
  assert.equal(freshIds.size, 1, '重放返回同一对象');
  // 处理中的请求重试：最终成功重放 201
  const retry = await fire();
  ok(retry, 201);
  assert.equal(retry.headers['idempotency-replayed'], 'true');
  assert.equal(retry.body.id, fresh[0].body.id);
  assert.equal((await h.pool.query('select count(*)::int as n from patients where family_id = $1', [familyId])).rows[0].n, 1);
  // createFamily 并发同理（先清空种子家庭：建家要求还没有家庭、调用者没有资格）
  await h.resetWorld();
  const fk = key();
  const fam = await Promise.all(Array.from({ length: 6 }, () => h.api('POST', '/families', { as: 'ac11-me', headers: { 'idempotency-key': fk }, body: { displayName: '并发家庭' } })));
  assert.equal(fam.filter(r => r.status === 201).length + fam.filter(r => r.status === 409).length, 6);
  const famIds = new Set(fam.filter(r => r.status === 201).map(r => r.body.family.id));
  assert.equal(famIds.size, 1);
  const adminRows = (await h.pool.query("select count(*)::int as n from memberships where family_id = $1 and role = 'admin'", [[...famIds][0]])).rows[0].n;
  assert.equal(adminRows, 1);
  // 确定性复现"处理中"：上面的并发通常在毫秒内完成而直接走重放分支，409 分支需要显式构造。
  // 情形 1：另一连接持有同键的未提交插入 → 本请求等锁至 lock_timeout(3s) → 409 IDEMPOTENCY_IN_PROGRESS + Retry-After，不携带对象字段
  const fam2 = await seedFamily(h, { members: ['ac11-holder'] });
  const me = h.account('ac11-holder');
  const holder = new Client({ host: '127.0.0.1', port: h.port, user: 'postgres', password: 'test', database: 'slc001' });
  await holder.connect();
  const heldKey = key();
  try {
    await holder.query('begin');
    await holder.query(`insert into idempotency_keys (account_id, operation, family_id, key, payload_fingerprint, status) values ($1, 'createPatient', $2, $3, 'holder', 'in_progress')`, [me, fam2.familyId, heldKey]);
    const t0 = Date.now();
    const waited = await h.api('POST', patientsPath(fam2.familyId), { as: 'ac11-holder', headers: { 'idempotency-key': heldKey }, body });
    ok(waited, 409);
    assert.equal(waited.body.code, 'IDEMPOTENCY_IN_PROGRESS');
    assert.ok(Number(waited.headers['retry-after']) >= 1, 'Retry-After 为秒数');
    assert.ok(Date.now() - t0 >= 2500, '确实等待持有者直到 lock_timeout');
    assert.deepEqual(Object.keys(waited.body).sort(), ['code', 'message', 'requestId'], '不携带对象字段');
    assert.ok(!waited.text.includes('holder'));
  } finally {
    await holder.query('rollback');
    await holder.end();
  }
  // 持有者放弃后同键重试：fresh 201
  const afterRelease = await h.api('POST', patientsPath(fam2.familyId), { as: 'ac11-holder', headers: { 'idempotency-key': heldKey }, body });
  ok(afterRelease, 201);
  assert.equal(afterRelease.headers['idempotency-replayed'], 'false');
  // 情形 2：已提交但未完成（服务崩溃残留）的占键 → 409；清理后同键可重试
  const crashedKey = key();
  await h.pool.query(`insert into idempotency_keys (account_id, operation, family_id, key, payload_fingerprint, status) values ($1, 'createPatient', $2, $3, 'crashed', 'in_progress')`, [me, fam2.familyId, crashedKey]);
  const stale = await h.api('POST', patientsPath(fam2.familyId), { as: 'ac11-holder', headers: { 'idempotency-key': crashedKey }, body });
  ok(stale, 409);
  assert.equal(stale.body.code, 'IDEMPOTENCY_IN_PROGRESS');
  assert.ok(Number(stale.headers['retry-after']) >= 1);
  assert.ok(!('id' in stale.body) && !stale.text.includes('crashed'));
  await h.pool.query(`delete from idempotency_keys where account_id = $1 and key = $2`, [me, crashedKey]);
  const recovered = await h.api('POST', patientsPath(fam2.familyId), { as: 'ac11-holder', headers: { 'idempotency-key': crashedKey }, body });
  ok(recovered, 201);
  assert.equal(recovered.headers['idempotency-replayed'], 'false');
  assert.notEqual(recovered.body.id, afterRelease.body.id);
  assert.equal((await h.pool.query('select count(*)::int as n from patients where family_id = $1', [fam2.familyId])).rows[0].n, 2, '两次 fresh 各创建一份，409 不创建');
});

test('AC-012 创建事务失败：503 不暴露底层信息，无残留；恢复后仅创建一份', async () => {
  await h.resetWorld();
  await h.pool.query(`create or replace function fh_fail_admin() returns trigger language plpgsql as $$ begin raise exception 'INJECTED-SECRET memberships failure'; end $$`);
  await h.pool.query(`drop trigger if exists fh_fail_admin on memberships`);
  await h.pool.query(`create trigger fh_fail_admin before insert on memberships for each row when (new.role = 'admin') execute function fh_fail_admin()`);
  const k = key();
  const before = await counts(h);
  let res;
  try {
    res = await h.api('POST', '/families', { as: 'ac12-me', headers: { 'idempotency-key': k }, body: { displayName: '事务失败的家' } });
  } finally {
    await h.pool.query(`drop trigger fh_fail_admin on memberships`);
  }
  ok(res, 503);
  assert.equal(res.body.code, 'SERVICE_UNAVAILABLE');
  assert.deepEqual(Object.keys(res.body).sort(), ['code', 'message', 'requestId']);
  assert.ok(!res.text.includes('INJECTED') && !res.text.includes('memberships') && !res.text.includes('P0001') && !res.text.includes('familyId'));
  assert.equal(res.headers['retry-after'], undefined);
  assert.deepEqual(await counts(h), before, '家庭、幂等键与资格全部回滚');
  const orphan = (await h.pool.query(`select count(*)::int as n from families f where not exists (select 1 from memberships m where m.family_id = f.id)`)).rows[0].n;
  assert.equal(orphan, 0, '不留无管理员的可见家庭');
  // 恢复后用同一键重试：首次真正创建（replayed=false），仅一份
  const retry = await h.api('POST', '/families', { as: 'ac12-me', headers: { 'idempotency-key': k }, body: { displayName: '事务失败的家' } });
  ok(retry, 201);
  assert.equal(retry.headers['idempotency-replayed'], 'false');
  assert.equal((await h.pool.query("select count(*)::int as n from families where display_name = '事务失败的家'")).rows[0].n, 1);
  const again = await h.api('POST', '/families', { as: 'ac12-me', headers: { 'idempotency-key': k }, body: { displayName: '事务失败的家' } });
  ok(again, 201);
  assert.equal(again.headers['idempotency-replayed'], 'true');
  assert.equal((await h.pool.query("select count(*)::int as n from families where display_name = '事务失败的家'")).rows[0].n, 1);
});

test('AC-013 不同账号键不串用：同一家庭两个成员同键同载荷各得独立对象，不能回放对方结果', async () => {
  // CHG-011 改写：一号一家（DEC-030）与单家庭服务器（DEC-032）之后，两个账号各自建家的旧写法不再可达；
  // 改为同一家庭的两个已登录成员碰巧用了相同的幂等键与请求体，分别创建患者档案
  const { familyId } = await seedFamily(h, { members: [{ name: 'ac13-a', role: 'admin' }, 'ac13-b'] });
  const k = key();
  const body = { displayName: '撞键的患者', birthDate: '2019-05-06' };
  const a = await h.api('POST', patientsPath(familyId), { as: 'ac13-a', headers: { 'idempotency-key': k }, body });
  const b = await h.api('POST', patientsPath(familyId), { as: 'ac13-b', headers: { 'idempotency-key': k }, body });
  ok(a, 201);
  ok(b, 201);
  assert.equal(b.headers['idempotency-replayed'], 'false', 'B 的首次请求不会被当成 A 的重放');
  assert.notEqual(a.body.id, b.body.id);
  assert.deepEqual([a.body.displayName, b.body.displayName], ['撞键的患者', '撞键的患者']);
  const a2 = await h.api('POST', patientsPath(familyId), { as: 'ac13-a', headers: { 'idempotency-key': k }, body });
  ok(a2, 201);
  assert.equal(a2.headers['idempotency-replayed'], 'true');
  assert.deepEqual(a2.body, a.body, 'A 重放只得到 A 自己创建的患者');
  const b2 = await h.api('POST', patientsPath(familyId), { as: 'ac13-b', headers: { 'idempotency-key': k }, body });
  ok(b2, 201);
  assert.equal(b2.headers['idempotency-replayed'], 'true');
  assert.deepEqual(b2.body, b.body, 'B 重放只得到 B 自己创建的患者');
  const rows = (await h.pool.query('select id from patients where family_id = $1 order by id', [familyId])).rows.map(r => r.id);
  assert.deepEqual(rows, [a.body.id, b.body.id].sort(), '恰好两位患者，各自独立');
  // createPatient 的作用域包含家庭：同账号同键不同家庭 → 两个对象
  const f1 = await seedFamily(h, { members: ['ac13-a'] });
  const f2 = await seedFamily(h, { members: ['ac13-a'] });
  const pk = key();
  const p1 = await h.api('POST', patientsPath(f1.familyId), { as: 'ac13-a', headers: { 'idempotency-key': pk }, body: { displayName: '跨家庭同键' } });
  const p2 = await h.api('POST', patientsPath(f2.familyId), { as: 'ac13-a', headers: { 'idempotency-key': pk }, body: { displayName: '跨家庭同键' } });
  ok(p1, 201);
  ok(p2, 201);
  assert.equal(p2.headers['idempotency-replayed'], 'false');
  assert.notEqual(p1.body.id, p2.body.id);
});

test('AC-014 稳定分页：首屏快照上界内按 (createdAt, id) 升序不重不漏；新增项只在新首屏出现', async () => {
  const base = Date.parse('2026-01-01T00:00:00Z');
  const ts = i => new Date(base + i * 1000).toISOString();
  const patients = [
    { displayName: 'P0', createdAt: ts(0) },
    { displayName: 'P1', createdAt: ts(1) },
    { displayName: 'P2', createdAt: ts(1) }, // 与 P1 同一 createdAt：按 id 决定顺序
    { displayName: 'P3', createdAt: ts(2) },
    { displayName: 'P4', createdAt: ts(3) },
    { displayName: 'P5', createdAt: ts(4) },
    { displayName: 'P6', createdAt: ts(5) },
  ];
  const { familyId, patientIds } = await seedFamily(h, { members: ['ac14-me'], patients });
  const first = await h.api('GET', patientsPath(familyId), { as: 'ac14-me', query: { pageSize: '3' } });
  ok(first, 200);
  // 首屏之后新建一个档案（created_at 晚于快照上界）
  const created = await h.api('POST', patientsPath(familyId), { as: 'ac14-me', headers: { 'idempotency-key': key() }, body: { displayName: '首屏后新建' } });
  ok(created, 201);
  const seen = [];
  let cursor = first.body.nextCursor;
  const pages = [[...first.body.items]];
  while (cursor) {
    const page = await h.api('GET', patientsPath(familyId), { as: 'ac14-me', query: { pageSize: '3', cursor } });
    ok(page, 200);
    pages.push([...page.body.items]);
    cursor = page.body.nextCursor;
  }
  for (const p of pages) seen.push(...p.map(i => i.id));
  assert.equal(pages.length, 3);
  assert.deepEqual(pages.map(p => p.length), [3, 3, 1]);
  assert.equal(new Set(seen).size, 7, '不重不漏');
  assert.deepEqual(new Set(seen), new Set(patientIds));
  assert.ok(!seen.includes(created.body.id), '快照后新增项不出现在旧游标链中');
  const byId = Object.fromEntries(first.body.items.concat(pages.flat()).map(i => [i.id, i]));
  const sorted = [...patientIds].sort((x, y) => {
    const dx = Date.parse(byId[x].createdAt) - Date.parse(byId[y].createdAt);
    return dx !== 0 ? dx : (x < y ? -1 : x > y ? 1 : 0);
  });
  assert.deepEqual(seen, sorted, '严格按 (createdAt, id) 升序');
  assert.deepEqual(seen.slice(1, 3), patientIds.slice(1, 3).sort(), '同一 createdAt 的两条按 id 升序');
  // 新一轮首屏包含新增项，且位于末尾
  const fresh = await h.api('GET', patientsPath(familyId), { as: 'ac14-me', query: { pageSize: '10' } });
  ok(fresh, 200);
  assert.equal(fresh.body.items.length, 8);
  assert.equal(fresh.body.items.at(-1).id, created.body.id);
  assert.equal(fresh.body.nextCursor, null);
});
