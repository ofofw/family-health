// SLC-006 集成测试（关注）：AC-609 关注互不影响、AC-610 关注与取消的全过程、AC-611 他家庭的患者与撤销资格、AC-612 关注参数校验。
// 关注项是账号私有的快捷入口，只存选择、不复制读数（DEC-026）；这是服务端集成层证据，不是真实登录或真机验收。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { startHarness, seedFamily, revoke, key } from './harness.mjs';
import {
  ScriptedPort, seedDoc, ok, OBS, DAY, detail, remove, restore, indicators, groupResults, results, follows, follow, unfollow, groupList, pick, notFoundShape,
} from './slc006-fixture.mjs';

const HB = { name: '血红蛋白', unit: 'g/L' };
const latestOf = (value, day, doc, title) => ({ value, observedOn: DAY(day), document: { documentId: doc.id, title } });
const followedBy = res => res.body.items.map(g => [g.name, g.unit, g.followedByCaller, g.followId]);
/** 契约的 422：固定错误码 + 逐字段违规列表（顺序即参数顺序）。 */
const validation = (res, violations, note = '') => {
  ok(res, 422, note);
  assert.equal(res.body.code, 'VALIDATION_FAILED', note);
  assert.deepEqual(res.body.violations, violations, note);
};
const stateConflict = (res, note = '') => {
  ok(res, 409, note);
  assert.equal(res.body.code, 'STATE_CONFLICT', note);
};

let h;
let port;
before(async () => {
  port = new ScriptedPort();
  h = await startHarness({ recognition: port });
});
after(async () => {
  await h?.stop();
});

/** 一位患者、一份带日精度血红蛋白结果的报告。 */
async function seedReport(as, f, p, tag, value = '131', day = '2026-11-20', title = '血常规报告') {
  return seedDoc(h, port, as, f, { tag, patientId: p, title, observations: [OBS('血红蛋白', value, { unit: 'g/L', observedOn: DAY(day) })] });
}

// ---------- AC-609 ----------
test('AC-609 关注互不影响：爸爸看不到也取消不了妈妈的关注；两人查到的报告与指标结果相同；重复关注 409，同键重放返回首次结果，取消后重放 404 不重建', async () => {
  const fam = await seedFamily(h, { members: ['mama', 'papa'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const r = await seedReport('mama', f, p, 'AC609');
  assert.deepEqual((await follows(h, 'mama', f, p)).body, { items: [] }, '初始没有关注项');
  const k = key();
  const first = await follow(h, 'mama', f, p, HB, k);
  ok(first, 201);
  assert.equal(first.headers['idempotency-replayed'], 'false');
  assert.deepEqual(first.body, { id: first.body.id, familyId: f, patientId: p, ...HB, createdAt: first.body.createdAt, latest: latestOf('131', '2026-11-20', r.doc, '血常规报告') }, '关注项只存选择：latest 在查询时计算');
  // 爸爸：看不到、取消不了（同一个 404）
  assert.deepEqual((await follows(h, 'papa', f, p)).body, { items: [] }, '关注是账号私有的');
  notFoundShape(await unfollow(h, 'papa', f, p, first.body.id), '取消他人的关注项');
  assert.equal((await follows(h, 'mama', f, p)).body.items.length, 1, '妈妈的关注项不受影响');
  // 两人查到的报告与指标结果相同；关注状态只反映调用者
  const [mine, his] = [await indicators(h, 'mama', f, p), await indicators(h, 'papa', f, p)];
  assert.deepEqual(groupList(mine), groupList(his));
  assert.deepEqual(mine.body.items[0].latest, his.body.items[0].latest);
  assert.deepEqual(followedBy(mine), [['血红蛋白', 'g/L', true, first.body.id]]);
  assert.deepEqual(followedBy(his), [['血红蛋白', 'g/L', false, null]]);
  const [mineR, hisR] = [await groupResults(h, 'mama', f, p, HB), await groupResults(h, 'papa', f, p, HB)];
  assert.deepEqual(mineR.body.results, hisR.body.results);
  assert.deepEqual([mineR.body.followedByCaller, mineR.body.followId, hisR.body.followedByCaller, hisR.body.followId], [true, first.body.id, false, null]);
  // 重复关注 409；同键重放返回首次结果
  stateConflict(await follow(h, 'mama', f, p, HB), '再次关注同一分组');
  const replay = await follow(h, 'mama', f, p, HB, k);
  ok(replay, 201, '同键重放');
  assert.equal(replay.headers['idempotency-replayed'], 'true');
  assert.deepEqual(replay.body, first.body, '重放返回首次结果');
  assert.equal((await follows(h, 'mama', f, p)).body.items.length, 1, '没有多出一项');
  // 取消后再次重放同一幂等键：404，不重建
  const cancelled = await unfollow(h, 'mama', f, p, first.body.id);
  ok(cancelled, 200);
  assert.deepEqual(cancelled.body, { items: [] }, '返回取消后的列表');
  notFoundShape(await follow(h, 'mama', f, p, HB, k), '取消后重放同一键');
  assert.deepEqual((await follows(h, 'mama', f, p)).body, { items: [] }, '不重建');
  assert.deepEqual(followedBy(await indicators(h, 'mama', f, p)), [['血红蛋白', 'g/L', false, null]], '概览反映取消');
  // 取消后换一个新键可以再次关注
  const again = await follow(h, 'mama', f, p, HB, key());
  ok(again, 201);
  assert.notEqual(again.body.id, first.body.id);
});

// ---------- AC-610 ----------
test('AC-610 关注与取消的全过程：关注后出现在列表里并带最近结果；来源资料删除后入口保留且不残留旧值；恢复后跟随当前状态；取消后列表不再包含，资料与指标不受影响', async () => {
  const fam = await seedFamily(h, { members: ['n-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const r = await seedReport('n-me', f, p, 'AC610');
  const created = await follow(h, 'n-me', f, p, HB);
  ok(created, 201);
  let list = await follows(h, 'n-me', f, p);
  assert.deepEqual(list.body.items.map(x => [x.name, x.unit, x.latest]), [['血红蛋白', 'g/L', latestOf('131', '2026-11-20', r.doc, '血常规报告')]], '关注后出现在列表里并带最近结果');
  // 来源资料进回收站：入口保留，显式给出「当前没有结果」，不残留旧值或原文
  const del = await remove(h, 'n-me', f, r.doc.id, r.doc.version);
  ok(del, 200);
  list = await follows(h, 'n-me', f, p);
  assert.deepEqual(list.body.items.map(x => [x.id, x.name, x.unit, x.latest]), [[created.body.id, '血红蛋白', 'g/L', null]], '入口保留，latest 为 null');
  for (const stale of ['131', '2026-11-20', '血常规报告', r.doc.id]) assert.equal(list.text.includes(stale), false, `不残留旧值或原文：${stale}`);
  assert.deepEqual(groupList(await indicators(h, 'n-me', f, p)), [], '来源全部删除后分组消失');
  notFoundShape(await groupResults(h, 'n-me', f, p, HB), '分组消失后查结果');
  // 恢复：跟随当前状态
  ok(await restore(h, 'n-me', f, r.doc.id, del.body.version), 200);
  list = await follows(h, 'n-me', f, p);
  assert.deepEqual(list.body.items.map(x => x.latest), [latestOf('131', '2026-11-20', r.doc, '血常规报告')], '恢复后最近结果回来');
  // 取消：列表不再包含；资料与指标结果不受影响
  const after = await unfollow(h, 'n-me', f, p, created.body.id);
  ok(after, 200);
  assert.deepEqual(after.body, { items: [] });
  assert.deepEqual((await follows(h, 'n-me', f, p)).body, { items: [] });
  ok(await detail(h, 'n-me', f, r.doc.id), 200, '资料不受影响');
  assert.deepEqual((await groupResults(h, 'n-me', f, p, HB)).body.results.map(pick), [{ value: '131', numericValue: '131', observedOn: DAY('2026-11-20'), plottable: true }], '指标结果不受影响');
  notFoundShape(await unfollow(h, 'n-me', f, p, created.body.id), '再次取消同一个关注项');
});

// ---------- AC-611 ----------
test('AC-611 他家庭的患者与撤销资格：对别的家庭的患者查指标、关注、列关注、取消都是同一个 404；撤销资格后对自己的家庭同样 404（含撤销前那次关注的同键重放，资格先于重放）；他人签发的游标 422', async () => {
  const a = await seedFamily(h, { members: ['q-me'], patients: [{ displayName: '甲' }] });
  const b = await seedFamily(h, { members: ['q-other'], patients: [{ displayName: '乙' }] });
  const c = await seedFamily(h, { members: ['q-c1', 'q-c2'], patients: [{ displayName: '丙' }] });
  const pa = a.patientIds[0];
  const pb = b.patientIds[0];
  await seedReport('q-me', a.familyId, pa, 'AC611-A');
  await seedReport('q-other', b.familyId, pb, 'AC611-B');
  await seedDoc(h, port, 'q-c1', c.familyId, {
    tag: 'AC611-C', patientId: c.patientIds[0], title: '丙的报告',
    observations: [OBS('白细胞计数', '5.0', { unit: '10^9/L', observedOn: DAY('2026-03-01') }), OBS('血红蛋白', '120', { unit: 'g/L', observedOn: DAY('2026-03-01') })],
  });
  // 别的家庭的患者：把自己的家庭 + 别家的患者，或别家的家庭 + 别家的患者，都是同一个 404
  for (const [familyId, patientId] of [
    [a.familyId, pb],
    [b.familyId, pb],
  ]) {
    notFoundShape(await indicators(h, 'q-me', familyId, patientId), '查指标');
    notFoundShape(await groupResults(h, 'q-me', familyId, patientId, HB), '查结果');
    notFoundShape(await follows(h, 'q-me', familyId, patientId), '列关注');
    notFoundShape(await follow(h, 'q-me', familyId, patientId, HB), '关注');
    notFoundShape(await unfollow(h, 'q-me', familyId, patientId, randomUUID()), '取消');
  }
  notFoundShape(await unfollow(h, 'q-me', a.familyId, pa, randomUUID()), '取消不存在的关注项');
  assert.deepEqual((await follows(h, 'q-other', b.familyId, pb)).body, { items: [] }, '没有替别人创建关注项');
  // 撤销资格后：对自己的家庭、自己的患者做同样操作 → 404
  const ownKey = key();
  const own = await follow(h, 'q-me', a.familyId, pa, HB, ownKey);
  ok(own, 201, '撤销前关注');
  await revoke(h, a.familyId, h.account('q-me'));
  notFoundShape(await indicators(h, 'q-me', a.familyId, pa), '撤销后查指标');
  notFoundShape(await groupResults(h, 'q-me', a.familyId, pa, HB), '撤销后查结果');
  notFoundShape(await follows(h, 'q-me', a.familyId, pa), '撤销后列关注');
  notFoundShape(await follow(h, 'q-me', a.familyId, pa, HB), '撤销后关注');
  notFoundShape(await unfollow(h, 'q-me', a.familyId, pa, randomUUID()), '撤销后取消');
  // 资格先于重放（INV-008）：拿撤销前那次关注的幂等键重放，同样是 404，不返回首次结果、不标重放
  const revokedReplay = await follow(h, 'q-me', a.familyId, pa, HB, ownKey);
  notFoundShape(revokedReplay, '撤销后同键重放');
  assert.equal(revokedReplay.headers['idempotency-replayed'], undefined, '撤销后重放不标 idempotency-replayed');
  // 夹具：恢复资格（产品内的重新邀请不在本用例范围）。撤销期间的重放既没有新建第二项，也没有动幂等记录：列表仍只有原来那一项，同键重放返回首次结果
  const back = await h.pool.query(`update memberships set status = 'active', version = version + 1 where family_id = $1 and account_id = $2 and status = 'removed'`, [a.familyId, h.account('q-me')]);
  assert.equal(back.rowCount, 1, '夹具：恢复被撤销的资格');
  assert.deepEqual((await follows(h, 'q-me', a.familyId, pa)).body.items.map(x => x.id), [own.body.id], '撤销期间的重放没有新建关注项');
  const replay = await follow(h, 'q-me', a.familyId, pa, HB, ownKey);
  ok(replay, 201, '恢复资格后同键重放');
  assert.equal(replay.headers['idempotency-replayed'], 'true', '返回首次结果');
  assert.deepEqual(replay.body, own.body, '与首次创建相同');
  // 他人签发的游标：与篡改、过期同一结构
  const first = await indicators(h, 'q-c1', c.familyId, c.patientIds[0], { pageSize: '1' });
  ok(first, 200);
  assert.ok(first.body.nextCursor);
  validation(await indicators(h, 'q-c2', c.familyId, c.patientIds[0], { pageSize: '1', cursor: first.body.nextCursor }), [{ field: 'cursor', reason: 'invalid' }], '他人签发的游标');
  validation(await indicators(h, 'q-c1', c.familyId, c.patientIds[0], { pageSize: '1', cursor: first.body.nextCursor.slice(0, -2) + 'xx' }), [{ field: 'cursor', reason: 'invalid' }], '篡改的游标');
});

// ---------- AC-612 ----------
test('AC-612 关注参数校验：不存在的分组、超长项目名、空单位都是 422 且不写入；每患者每账号上限 50 项；无单位分组只用 unit=null 表示；查询参数同口径', async () => {
  const fam = await seedFamily(h, { members: ['y-me', 'y-other'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  // 51 个分组：50 个可关注 + 第 51 个留给上限用；另有一个无单位的分组
  const names = Array.from({ length: 51 }, (_, i) => `项目${String(i).padStart(2, '0')}`);
  await seedDoc(h, port, 'y-me', f, {
    tag: 'AC612', patientId: p, title: '校验报告',
    observations: [...names.map(n => OBS(n, '1', { unit: 'u', observedOn: DAY('2026-01-01') })), OBS('无单位项目', '5', { observedOn: DAY('2026-01-01') })],
  });
  const nothing = async note => assert.deepEqual((await follows(h, 'y-me', f, p)).body, { items: [] }, note);
  validation(await follow(h, 'y-me', f, p, { name: '不存在的项目', unit: 'u' }), [{ field: 'name', reason: 'invalid' }], '项目名不存在');
  validation(await follow(h, 'y-me', f, p, { name: '无单位项目', unit: 'u' }), [{ field: 'unit', reason: 'invalid' }], '项目名存在但单位不同');
  validation(await follow(h, 'y-me', f, p, { name: '项'.repeat(121), unit: 'u' }), [{ field: 'name', reason: 'invalid' }], '项目名超过 120 个字符');
  validation(await follow(h, 'y-me', f, p, { name: '项目00', unit: '' }), [{ field: 'unit', reason: 'invalid' }], '单位为空串');
  await nothing('422 都不写入');
  // 无单位的分组只能用 unit=null 表示
  const bare = await follow(h, 'y-me', f, p, { name: '无单位项目', unit: null });
  ok(bare, 201, '无单位分组用 unit=null 关注');
  assert.equal(bare.body.unit, null);
  // 上限 50：已有 1 项，再关注 49 项后第 51 项 422
  for (const n of names.slice(0, 49)) ok(await follow(h, 'y-me', f, p, { name: n, unit: 'u' }), 201, `关注 ${n}`);
  assert.equal((await follows(h, 'y-me', f, p)).body.items.length, 50);
  validation(await follow(h, 'y-me', f, p, { name: names[49], unit: 'u' }), [{ field: 'name', reason: 'out_of_range' }], '第 51 项');
  assert.equal((await follows(h, 'y-me', f, p)).body.items.length, 50, '超限不写入');
  // 上限按账号计：另一个账号仍可以关注
  ok(await follow(h, 'y-other', f, p, { name: names[49], unit: 'u' }), 201, '上限按账号计');
  // 取消一项后可以再关注
  ok(await unfollow(h, 'y-me', f, p, bare.body.id), 200);
  ok(await follow(h, 'y-me', f, p, { name: names[49], unit: 'u' }), 201, '取消后腾出名额');
  // 列表按创建时间升序，最多 50 项
  const list = await follows(h, 'y-me', f, p);
  assert.equal(list.body.items.length, 50);
  const times = list.body.items.map(x => x.createdAt);
  assert.deepEqual(times, [...times].sort(), '按创建时间升序');
  // 查询参数同口径：空串 422；没有这个分组 404，与该患者没有任何已确认结果时同一结构
  validation(await results(h, 'y-me', f, p, { name: '项目00', unit: '' }), [{ field: 'unit', reason: 'required' }], '查询单位为空串（空串沿用既有约定：required）');
  validation(await results(h, 'y-me', f, p, { name: '', unit: 'u' }), [{ field: 'name', reason: 'required' }], '查询项目名为空串');
  validation(await results(h, 'y-me', f, p, { unit: 'u' }), [{ field: 'name', reason: 'required' }], '查询缺项目名');
  notFoundShape(await results(h, 'y-me', f, p, { name: '无单位项目', unit: 'u' }), '没有这个分组');
  ok(await results(h, 'y-me', f, p, { name: '无单位项目' }), 200, '无单位分组：不传 unit');
  ok(await results(h, 'y-me', f, p, { name: '项目00', unit: 'u' }), 200);
  const empty = await seedFamily(h, { members: ['y-me'], patients: [{ displayName: '没有结果的孩子' }] });
  notFoundShape(await results(h, 'y-me', empty.familyId, empty.patientIds[0], { name: '无单位项目', unit: 'u' }), '没有任何结果的患者');
});
