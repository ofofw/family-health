// SLC-006 集成测试（删除传播，INV-007）：AC-613 删除传播到趋势与关注、AC-614 改归属后按新归属。
// 搜索、指标概览与结果、关注列表都按资料的当前状态实时计算；这是服务端集成层证据，不是真实登录或真机验收。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { purgeDueDocuments } from '../../services/api/dist/maintenance/purge.js';
import { startHarness, seedFamily } from './harness.mjs';
import {
  ScriptedPort, seedDoc, search, ok, OBS, DAY, detail, patch, remove, restore, recognize, pageTexts, sleep,
  indicators, groupResults, follows, follow, sameSet, hit, versionOf, fieldMatch,
} from './slc006-fixture.mjs';

const HB = { name: '血红蛋白', unit: 'g/L' };
const latestOf = (value, day, doc, title) => ({ value, observedOn: DAY(day), document: { documentId: doc.id, title } });
/** 三处视图里与「这份资料是否计入」相关的摘要。 */
async function views(h, as, f, p) {
  const list = await indicators(h, as, f, p);
  const res = await groupResults(h, as, f, p, HB); // 分组消失时 404（契约行为），摘要里记为 null
  const fl = await follows(h, as, f, p);
  for (const r of [list, fl]) ok(r, 200, '夹具：视图可查');
  assert.ok([200, 404].includes(res.status), '夹具：查结果要么 200 要么分组不存在');
  const hb = list.body.items.find(g => g.name === '血红蛋白');
  return {
    text: [list, res, fl].map(r => r.text).join('\n'),
    summary: {
      count: hb?.resultCount ?? 0,
      latest: hb?.latest ?? null,
      values: res.status === 200 ? res.body.results.map(r => [r.value, r.document.documentId]) : null,
      followed: fl.body.items.map(x => [x.name, x.unit, x.latest]),
    },
  };
}

let h;
let port;
before(async () => {
  port = new ScriptedPort();
  h = await startHarness({ recognition: port });
});
after(async () => {
  await h?.stop();
});

// ---------- AC-613 ----------
test('AC-613 删除传播到趋势与关注：删除后搜索、指标概览与结果、关注列表都不再包含该资料；清除后同样不出现，此前排队的识别任务写回的正文不会让它重新可搜；删除期间恢复的一份按当前状态重新出现', async () => {
  const fam = await seedFamily(h, { members: ['z-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const a = await seedDoc(h, port, 'z-me', f, { tag: 'AC613-A', patientId: p, title: '甲报告', texts: ['甲报告的正文 甲片段'], observations: [OBS('血红蛋白', '131', { unit: 'g/L', observedOn: DAY('2026-05-01') })] });
  const b = await seedDoc(h, port, 'z-me', f, { tag: 'AC613-B', patientId: p, title: '乙报告', texts: ['乙报告的正文 乙片段'], observations: [OBS('血红蛋白', '126', { unit: 'g/L', observedOn: DAY('2026-04-01') })] });
  const followed = await follow(h, 'z-me', f, p, HB);
  ok(followed, 201);
  const A = latestOf('131', '2026-05-01', a.doc, '甲报告');
  const B = latestOf('126', '2026-04-01', b.doc, '乙报告');
  const expectedWith = count => ({ count, latest: count === 2 ? A : B, values: [['126', b.doc.id], ...(count === 2 ? [['131', a.doc.id]] : [])], followed: [['血红蛋白', 'g/L', count === 2 ? A : B]] });
  sameSet(await hit(h, 'z-me', f, { q: '片段' }), [a.doc.id, b.doc.id]);
  assert.deepEqual((await views(h, 'z-me', f, p)).summary, expectedWith(2), '夹具：两份都计入');

  // 此前排队的识别任务：对甲再发起一次识别，停在执行中，稍后才写回正文
  let release;
  let done = false;
  const gate = new Promise(r => {
    release = r;
  });
  port.plan(a.file.sha256, async input => {
    await gate;
    done = true;
    return { fields: {}, observations: [], pages: [{ sourceFileId: input.sources[0].sourceFileId, page: 1, text: '晚到任务的正文 晚到词' }] };
  });
  ok(await patch(h, 'z-me', f, a.doc.id, { expectedVersion: a.doc.version, title: a.doc.title }), 200, '版本前进');
  const req = await recognize(h, 'z-me', f, a.doc.id);
  ok(req, 201);
  const seen = port.inputs.length;
  while (port.inputs.length === seen) await sleep(5);

  // 删除甲
  ok(await remove(h, 'z-me', f, a.doc.id, await versionOf(h, 'z-me', f, a.doc.id)), 200);
  const afterDelete = await views(h, 'z-me', f, p);
  assert.deepEqual(afterDelete.summary, expectedWith(1), '指标概览、结果与关注列表的最近结果都不再包含甲');
  sameSet(await hit(h, 'z-me', f, { q: '片段' }), [b.doc.id], '搜索不再包含甲');
  assert.deepEqual(await hit(h, 'z-me', f, { q: '甲片段' }), []);

  // 清除甲
  await h.pool.query(`update documents set purge_at = now() - interval '1 second' where id = $1`, [a.doc.id]);
  await purgeDueDocuments(h.pool, h.storage);
  ok(await detail(h, 'z-me', f, a.doc.id), 404, '夹具：甲已清除');
  assert.deepEqual((await views(h, 'z-me', f, p)).summary, expectedWith(1), '清除后同样不出现');
  sameSet(await hit(h, 'z-me', f, { q: '片段' }), [b.doc.id]);

  // 此前排队的任务这时才写回：已清除的资料不会复活，也不会重新可搜
  release();
  while (!done) await sleep(5);
  await sleep(150); // 端口返回后执行器完成收尾（任务行已随资料级联清除：无正文可写）
  assert.deepEqual(await pageTexts(h, a.doc.id), [], '已清除的资料没有正文可写');
  assert.deepEqual(await hit(h, 'z-me', f, { q: '晚到词' }), [], '写回的正文不会让已清除的资料重新可搜');
  assert.deepEqual(await hit(h, 'z-me', f, { q: '甲片段' }), []);
  assert.deepEqual((await views(h, 'z-me', f, p)).summary, expectedWith(1));
  for (const stale of ['131', '甲片段', '晚到词', a.doc.id]) assert.equal((await views(h, 'z-me', f, p)).text.includes(stale), false, `不残留：${stale}`);

  // 删除期间恢复一份：乙进回收站后恢复，按当前状态重新出现
  const del = await remove(h, 'z-me', f, b.doc.id, await versionOf(h, 'z-me', f, b.doc.id));
  ok(del, 200);
  assert.deepEqual((await views(h, 'z-me', f, p)).summary, { count: 0, latest: null, values: null, followed: [['血红蛋白', 'g/L', null]] }, '来源全部在回收站：分组消失、关注入口保留且显式无结果');
  assert.deepEqual(await hit(h, 'z-me', f, { q: '片段' }), []);
  ok(await restore(h, 'z-me', f, b.doc.id, del.body.version), 200);
  assert.deepEqual((await views(h, 'z-me', f, p)).summary, expectedWith(1), '恢复后按当前状态重新出现');
  sameSet(await hit(h, 'z-me', f, { q: '片段' }), [b.doc.id]);
});

// ---------- AC-614 ----------
test('AC-614 改归属后按新归属：改归乙后甲的搜索、指标概览与结果不再包含它而乙包含，按乙的称呼可搜到；甲翻到后续页不含它；改回甲后恢复；旧游标不返回已不属于自己的资料', async () => {
  const fam = await seedFamily(h, { members: ['p2-me'], patients: [{ displayName: '甲' }, { displayName: '乙' }] });
  const { familyId: f, patientIds: [jia, yi] } = fam;
  const D = DAY('2026-03-01');
  const report = await seedDoc(h, port, 'p2-me', f, {
    tag: 'AC614-R', patientId: jia, title: '改归属报告', texts: ['报告正文里的词'],
    observations: [OBS('白细胞计数', '5.0', { unit: '10^9/L', observedOn: D }), OBS('血小板计数', '200', { unit: '10^9/L', observedOn: D })],
  });
  const own = await seedDoc(h, port, 'p2-me', f, { tag: 'AC614-OWN', patientId: jia, title: '甲自己的资料', texts: ['甲自己的词'], observations: [OBS('甲独有项目', '1', { unit: 'u', observedOn: D })] });
  const yis = await seedDoc(h, port, 'p2-me', f, { tag: 'AC614-YI', patientId: yi, title: '乙自己的资料', texts: ['乙自己的词'], observations: [OBS('乙独有项目', '2', { unit: 'u', observedOn: D }), OBS('乙第二项目', '3', { unit: 'u', observedOn: D })] });
  const state = async () => ({
    jia: {
      search: await hit(h, 'p2-me', f, { q: '词', patientId: jia }), // 三份资料的正文里都有这个词；各看各的患者
      groups: (await indicators(h, 'p2-me', f, jia)).body.items.map(g => [g.name, g.unit, g.resultCount]),
      wbc: (await groupResults(h, 'p2-me', f, jia, { name: '白细胞计数', unit: '10^9/L' })).status,
    },
    yi: {
      search: await hit(h, 'p2-me', f, { q: '词', patientId: yi }),
      groups: (await indicators(h, 'p2-me', f, yi)).body.items.map(g => [g.name, g.unit, g.resultCount]),
      wbc: (await groupResults(h, 'p2-me', f, yi, { name: '白细胞计数', unit: '10^9/L' })).status,
    },
  });
  const jiaOnly = [['甲独有项目', 'u', 1]];
  const withReport = [['甲独有项目', 'u', 1], ['白细胞计数', '10^9/L', 1], ['血小板计数', '10^9/L', 1]];
  const yiBase = [['乙独有项目', 'u', 1], ['乙第二项目', 'u', 1]];
  const yiWith = [...yiBase, ['白细胞计数', '10^9/L', 1], ['血小板计数', '10^9/L', 1]];
  assert.deepEqual(await state(), {
    jia: { search: [own.doc.id, report.doc.id], groups: withReport, wbc: 200 },
    yi: { search: [yis.doc.id], groups: yiBase, wbc: 404 },
  }, '夹具：报告原归甲');
  // 两人各自保留的旧游标（第一页之后）
  const jiaCursor = (await indicators(h, 'p2-me', f, jia, { pageSize: '1' })).body.nextCursor;
  const yiCursor = (await indicators(h, 'p2-me', f, yi, { pageSize: '1' })).body.nextCursor;
  assert.ok(yiCursor, '夹具：乙的指标也有后续页');
  const jiaDocs = (await search(h, 'p2-me', f, { patientId: jia, pageSize: '1' })).body;
  assert.deepEqual(jiaDocs.items.map(d => d.id), [own.doc.id], '最新的一份在前');
  const jiaDocsCursor = jiaDocs.nextCursor;
  assert.deepEqual((await search(h, 'p2-me', f, { patientId: jia, pageSize: '1', cursor: jiaDocsCursor })).body.items.map(d => d.id), [report.doc.id], '夹具：第二页原是这份报告');
  assert.deepEqual((await indicators(h, 'p2-me', f, jia, { pageSize: '1', cursor: jiaCursor })).body.items.map(g => g.name), ['白细胞计数'], '夹具：第二页原是报告上的分组');

  // 改归乙
  const moved = await patch(h, 'p2-me', f, report.doc.id, { expectedVersion: report.doc.version, patient: { action: 'set', value: yi } });
  ok(moved, 200);
  assert.equal(moved.body.patientId, yi);
  assert.deepEqual(await state(), {
    jia: { search: [own.doc.id], groups: jiaOnly, wbc: 404 }, // 甲不再包含它；分组随之消失
    yi: { search: [yis.doc.id, report.doc.id], groups: yiWith, wbc: 200 }, // 乙包含
  });
  const byName = await search(h, 'p2-me', f, { q: '乙' });
  assert.deepEqual(byName.body.items.find(d => d.id === report.doc.id).match, fieldMatch('patient', '乙'), '按乙的称呼可搜到它');
  assert.deepEqual((await groupResults(h, 'p2-me', f, yi, { name: '白细胞计数', unit: '10^9/L' })).body.results.map(r => [r.value, r.document.documentId, r.source]), [['5.0', report.doc.id, { sourceFileId: report.sourceFileId, page: 1 }]], '乙看到的结果带这份报告的入口与来源页');
  // 甲翻到后续页：不含它；两人保留的旧游标只返回仍属于自己的
  const jiaNext = await search(h, 'p2-me', f, { patientId: jia, pageSize: '1', cursor: jiaDocsCursor });
  ok(jiaNext, 200);
  assert.deepEqual(jiaNext.body.items, [], '甲的下一页不再有这份报告');
  assert.equal(jiaNext.body.nextCursor, null);
  const jiaGroupsNext = await indicators(h, 'p2-me', f, jia, { pageSize: '1', cursor: jiaCursor });
  assert.deepEqual(jiaGroupsNext.body.items, []);
  const yiGroupsNext = await indicators(h, 'p2-me', f, yi, { pageSize: '1', cursor: yiCursor });
  ok(yiGroupsNext, 200, '乙的旧游标仍可用');
  assert.deepEqual(yiGroupsNext.body.items.map(g => g.name), ['乙第二项目'], '乙的下一页是他现在拥有的分组');
  const yiGroupsThird = await indicators(h, 'p2-me', f, yi, { pageSize: '1', cursor: yiGroupsNext.body.nextCursor });
  assert.deepEqual(yiGroupsThird.body.items.map(g => g.name), ['白细胞计数'], '翻到后来归属乙的分组');
  for (const page of [yiGroupsNext, yiGroupsThird]) assert.ok(page.body.items.every(g => g.name !== '甲独有项目'), '乙的游标不返回甲的分组');
  const yiDocsNext = await search(h, 'p2-me', f, { patientId: yi, pageSize: '1', cursor: (await search(h, 'p2-me', f, { patientId: yi, pageSize: '1' })).body.nextCursor });
  assert.ok(yiDocsNext.body.items.every(d => d.patientId === yi), '游标只返回乙自己的资料');

  // 改回甲：恢复
  const back = await patch(h, 'p2-me', f, report.doc.id, { expectedVersion: moved.body.version, patient: { action: 'set', value: jia } });
  ok(back, 200);
  assert.deepEqual(await state(), {
    jia: { search: [own.doc.id, report.doc.id], groups: withReport, wbc: 200 },
    yi: { search: [yis.doc.id], groups: yiBase, wbc: 404 },
  }, '改回后恢复');
});
