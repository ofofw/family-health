// SLC-006 集成测试（指标）：AC-607 分组与回溯、AC-608 未确认与不可比结果、AC-106 可比性与日期、AC-615 同日多次与单个点。
// 观察值由可编排识别端口给出（或人工补录）；这是服务端集成层证据，不是真实登录、真机或真实 OCR 质量验收。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { startHarness, seedFamily } from './harness.mjs';
import {
  ScriptedPort, seedDoc, confirmAll, ok, OBS, DAY, detail, indicators, groupResults, createObservation, confirm, dismiss, link, remove, sameSet, groupList, pick,
} from './slc006-fixture.mjs';

const docLink = (doc, title) => ({ documentId: doc.id, title });
const latestOf = (value, day, doc, title) => ({ value, observedOn: DAY(day), document: docLink(doc, title) });
const byId = (x, y) => (x.id < y.id ? -1 : 1);
const valuesOf = res => res.body.results.map(r => r.value);

let h;
let port;
before(async () => {
  port = new ScriptedPort();
  h = await startHarness({ recognition: port });
});
after(async () => {
  await h?.stop();
});

// ---------- AC-607 ----------
test('AC-607 指标分组与回溯：按项目名与单位分组，概览给出结果数与最近一次日精度结果；每条结果保留原文并返回所属资料', async () => {
  const fam = await seedFamily(h, { members: ['a-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const JAN10 = DAY('2026-01-10');
  const r1 = await seedDoc(h, port, 'a-me', f, {
    tag: 'AC607-R1', patientId: p, title: '一月血常规',
    observations: [
      OBS('血红蛋白', '121', { unit: 'g/L', referenceRange: '115-150', flag: 'normal', observedOn: JAN10, page: 1 }),
      OBS('白细胞计数', '6.2', { unit: '10^9/L', observedOn: JAN10 }),
      OBS('血红蛋白', '12.5', { unit: 'g/dL', observedOn: DAY('2026-02-01') }),
      OBS('定性项目', '阴性', { observedOn: JAN10 }),
      OBS('同日项目', '5', { observedOn: JAN10 }),
      OBS('同日项目', '7', { observedOn: JAN10 }),
    ],
  });
  const r2 = await seedDoc(h, port, 'a-me', f, {
    tag: 'AC607-R2', patientId: p, pages: 2, title: '三月血常规',
    observations: [OBS('血红蛋白', '128', { unit: 'g/L', referenceRange: '115-150', flag: 'normal', observedOn: DAY('2026-03-12'), page: 2 }), OBS('白细胞计数', '7.0', { unit: '10^9/L' })],
  });
  const r3 = await seedDoc(h, port, 'a-me', f, {
    tag: 'AC607-R3', patientId: p, title: '十一月复查',
    observations: [
      OBS('血红蛋白', '130', { unit: 'g/L', observedOn: { precision: 'month', value: '2026-11' } }),
      OBS('页码越界项目', '1', { observedOn: DAY('2026-05-05'), page: 3 }), // 页码超出资料页数：无法定位到原件页
      OBS('单核细胞', '0.3', { unit: '%', observedOn: { precision: 'month', value: '2026-04' } }),
      OBS('淋巴细胞', '0.2', { unit: '%', observedOn: { precision: 'year', value: '2025' } }),
    ],
  });
  const obs = (doc, value) => doc.observations.find(o => o.value === value);
  const sameDay = r1.observations.filter(o => o.name === '同日项目').sort(byId);

  const list = await indicators(h, 'a-me', f, p);
  ok(list, 200);
  assert.equal(list.body.nextCursor, null, '不足一页：没有下一页');
  const brief = g => ({ name: g.name, unit: g.unit, resultCount: g.resultCount, latest: g.latest, followedBy: g.followedByCaller, followId: g.followId });
  assert.deepEqual(
    list.body.items.map(brief),
    [
      { name: '单核细胞', unit: '%', resultCount: 1, latest: null, followedBy: false, followId: null }, // 只有月精度：不用月精度顶替
      { name: '同日项目', unit: null, resultCount: 2, latest: latestOf(sameDay[0].value, '2026-01-10', r1.doc, '一月血常规'), followedBy: false, followId: null }, // 同日取观察值 id 最小者
      { name: '定性项目', unit: null, resultCount: 1, latest: latestOf('阴性', '2026-01-10', r1.doc, '一月血常规'), followedBy: false, followId: null },
      { name: '淋巴细胞', unit: '%', resultCount: 1, latest: null, followedBy: false, followId: null }, // 只有年精度：不用年精度顶替
      { name: '白细胞计数', unit: '10^9/L', resultCount: 2, latest: latestOf('6.2', '2026-01-10', r1.doc, '一月血常规'), followedBy: false, followId: null }, // 未知日期的那条不顶替
      { name: '血红蛋白', unit: 'g/L', resultCount: 3, latest: latestOf('128', '2026-03-12', r2.doc, '三月血常规'), followedBy: false, followId: null }, // 月精度的 11 月不顶替
      { name: '血红蛋白', unit: 'g/dL', resultCount: 1, latest: latestOf('12.5', '2026-02-01', r1.doc, '一月血常规'), followedBy: false, followId: null },
      { name: '页码越界项目', unit: null, resultCount: 1, latest: latestOf('1', '2026-05-05', r3.doc, '十一月复查'), followedBy: false, followId: null },
    ],
    '按项目名与单位分组；项目名按码点升序，同名无单位在前、单位升序',
  );

  // 回溯：每条结果保留原文，带所属资料入口、检查日期与来源页
  const hb = await groupResults(h, 'a-me', f, p, { name: '血红蛋白', unit: 'g/L' });
  ok(hb, 200);
  assert.deepEqual([hb.body.name, hb.body.unit, hb.body.followedByCaller, hb.body.followId, hb.body.truncated], ['血红蛋白', 'g/L', false, null, false]);
  const full = r => ({ observationId: r.observationId, document: r.document, ...pick(r), referenceRange: r.referenceRange, flag: r.flag, source: r.source });
  assert.deepEqual(
    hb.body.results.map(full),
    [
      { observationId: obs(r1, '121').id, document: docLink(r1.doc, '一月血常规'), value: '121', numericValue: '121', observedOn: JAN10, plottable: true, referenceRange: '115-150', flag: 'normal', source: { sourceFileId: r1.sourceFileId, page: 1 } },
      { observationId: obs(r2, '128').id, document: docLink(r2.doc, '三月血常规'), value: '128', numericValue: '128', observedOn: DAY('2026-03-12'), plottable: true, referenceRange: '115-150', flag: 'normal', source: { sourceFileId: r2.sourceFileId, page: 2 } },
      { observationId: obs(r3, '130').id, document: docLink(r3.doc, '十一月复查'), value: '130', numericValue: '130', observedOn: { precision: 'month', value: '2026-11' }, plottable: false, referenceRange: null, flag: null, source: { sourceFileId: r3.sourceFileId, page: 1 } },
    ],
    '按检查日期（月精度按起始日）升序；原文数值不舍入、不换算',
  );
  // 页码无法定位到原件页：只给资料入口
  const oor = await groupResults(h, 'a-me', f, p, { name: '页码越界项目' });
  ok(oor, 200);
  assert.deepEqual([oor.body.unit, oor.body.results.length, oor.body.results[0].document, oor.body.results[0].source, oor.body.results[0].plottable], [null, 1, docLink(r3.doc, '十一月复查'), null, true]);
  // 资料有多份原件、无法唯一定位时同样只给资料入口
  await h.pool.query(`insert into document_sources (document_id, source_file_id, page_from, page_to) values ($1, $2, 1, 1)`, [r1.doc.id, r2.sourceFileId]);
  const hb2 = await groupResults(h, 'a-me', f, p, { name: '血红蛋白', unit: 'g/L' });
  assert.deepEqual(hb2.body.results.map(r => [r.value, r.source]), [['121', null], ['128', { sourceFileId: r2.sourceFileId, page: 2 }], ['130', { sourceFileId: r3.sourceFileId, page: 1 }]], '多份原件覆盖同一页时不猜来源');

  // 概览翻页：顺序稳定、不重不漏；游标绑定页大小
  const first = await indicators(h, 'a-me', f, p, { pageSize: '3' });
  assert.deepEqual(groupList(first), [['单核细胞', '%'], ['同日项目', null], ['定性项目', null]]);
  const second = await indicators(h, 'a-me', f, p, { pageSize: '3', cursor: first.body.nextCursor });
  assert.deepEqual(groupList(second), [['淋巴细胞', '%'], ['白细胞计数', '10^9/L'], ['血红蛋白', 'g/L']]);
  const third = await indicators(h, 'a-me', f, p, { pageSize: '3', cursor: second.body.nextCursor });
  assert.deepEqual(groupList(third), [['血红蛋白', 'g/dL'], ['页码越界项目', null]]);
  assert.equal(third.body.nextCursor, null);
  const wrongSize = await indicators(h, 'a-me', f, p, { pageSize: '2', cursor: first.body.nextCursor });
  ok(wrongSize, 422, '游标与页大小不符');
});

// ---------- AC-608 ----------
test('AC-608 未确认与不可比结果：只有在档、未折叠资料上的已确认结果出现；确认或驳回后下一次查询反映当前状态', async () => {
  const fam = await seedFamily(h, { members: ['b-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const hb = { name: '血红蛋白', unit: 'g/L' };
  const main = await seedDoc(h, port, 'b-me', f, {
    tag: 'AC608-MAIN', patientId: p, title: '主报告', confirmObs: false,
    observations: [OBS('血红蛋白', '125', { unit: 'g/L', observedOn: DAY('2026-01-10') }), OBS('血红蛋白', '999', { unit: 'g/L', observedOn: DAY('2026-01-11') }), OBS('血红蛋白', '888', { unit: 'g/L', observedOn: DAY('2026-01-12') })],
  });
  const at = (doc, value) => doc.observations.find(o => o.value === value);
  ok(await confirm(h, 'b-me', f, main.doc.id, [{ observationId: at(main, '125').id, expectedVersion: 1 }]), 200);
  ok(await dismiss(h, 'b-me', f, at(main, '888').id, 1), 200); // 999 仍是待确认
  assert.deepEqual(valuesOf(await groupResults(h, 'b-me', f, p, hb)), ['125'], '待确认与已驳回的不出现');
  // 确认待确认的那条、驳回已确认的那条：下一次查询反映当前状态
  ok(await confirm(h, 'b-me', f, main.doc.id, [{ observationId: at(main, '999').id, expectedVersion: 1 }]), 200);
  assert.deepEqual(valuesOf(await groupResults(h, 'b-me', f, p, hb)), ['125', '999']);
  ok(await dismiss(h, 'b-me', f, at(main, '125').id, 2), 200);
  assert.deepEqual(valuesOf(await groupResults(h, 'b-me', f, p, hb)), ['999']);
  // 被折叠到重复资料上的副本：其已确认结果不出现
  const copy = await seedDoc(h, port, 'b-me', f, { tag: 'AC608-COPY', patientId: p, title: '副本报告', observations: [OBS('血红蛋白', '777', { unit: 'g/L', observedOn: DAY('2026-01-13') })] });
  ok(await link(h, 'b-me', f, main.doc.id, { duplicateDocumentId: copy.doc.id, expectedVersion: main.doc.version, expectedDuplicateVersion: copy.doc.version }), 201);
  assert.deepEqual(valuesOf(await groupResults(h, 'b-me', f, p, hb)), ['999'], '被折叠副本上的已确认结果不出现');
  // 删除主件即解除关联：副本恢复在档资格；主件在回收站期间不出现
  ok(await remove(h, 'b-me', f, main.doc.id, (await detail(h, 'b-me', f, main.doc.id)).body.version), 200);
  assert.deepEqual(valuesOf(await groupResults(h, 'b-me', f, p, hb)), ['777']);
  // 来源全部进了回收站：分组不再存在
  ok(await remove(h, 'b-me', f, copy.doc.id, (await detail(h, 'b-me', f, copy.doc.id)).body.version), 200, '关联也算人工写入：副本版本已前进');
  const afterDelete = await groupResults(h, 'b-me', f, p, hb);
  ok(afterDelete, 404, '没有任何已确认结果的分组不再存在');
});

test('AC-608 不可比结果：日精度且为完整十进制数值的结果可画点；无单位、定性值、「<5」、月精度与未知日期的已确认结果按原文列出且不可画点', async () => {
  const fam = await seedFamily(h, { members: ['c-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const D = DAY('2026-02-01');
  await seedDoc(h, port, 'c-me', f, {
    tag: 'AC608-MISC', patientId: p, title: '不可比报告',
    observations: [
      OBS('无单位项目', '5', { observedOn: D }),
      OBS('定性项目', '阴性', { observedOn: D }),
      OBS('微量元素', '<5', { unit: 'μmol/L', observedOn: D }),
      OBS('糖化血红蛋白', '6.1', { unit: '%', observedOn: { precision: 'month', value: '2026-02' } }),
      OBS('肌酐', '80', { unit: 'μmol/L' }),
      OBS('负值与小数', '-3.50', { unit: 'mg/L', observedOn: D }),
      OBS('带符号文本', '+5', { unit: 'u', observedOn: D }),
      OBS('科学计数', '1e3', { unit: 'u', observedOn: D }),
      OBS('区间值', '5-10', { unit: 'u', observedOn: D }),
      OBS('带空格', ' 5', { unit: 'u', observedOn: D }),
    ],
  });
  const expected = [
    ['无单位项目', null, [{ value: '5', numericValue: '5', observedOn: D, plottable: true }]],
    ['定性项目', null, [{ value: '阴性', numericValue: null, observedOn: D, plottable: false }]],
    ['微量元素', 'μmol/L', [{ value: '<5', numericValue: null, observedOn: D, plottable: false }]], // 不从「<5」里截取数字
    ['糖化血红蛋白', '%', [{ value: '6.1', numericValue: '6.1', observedOn: { precision: 'month', value: '2026-02' }, plottable: false }]],
    ['肌酐', 'μmol/L', [{ value: '80', numericValue: '80', observedOn: null, plottable: false }]],
    ['负值与小数', 'mg/L', [{ value: '-3.50', numericValue: '-3.50', observedOn: D, plottable: true }]], // 原样给出，不舍入
    ['带符号文本', 'u', [{ value: '+5', numericValue: null, observedOn: D, plottable: false }]],
    ['科学计数', 'u', [{ value: '1e3', numericValue: null, observedOn: D, plottable: false }]],
    ['区间值', 'u', [{ value: '5-10', numericValue: null, observedOn: D, plottable: false }]],
    ['带空格', 'u', [{ value: ' 5', numericValue: null, observedOn: D, plottable: false }]],
  ];
  for (const [name, unit, want] of expected) {
    const res = await groupResults(h, 'c-me', f, p, { name, unit });
    ok(res, 200, name);
    assert.deepEqual(res.body.results.map(pick), want, name);
  }
});

// ---------- AC-106 ----------
test('AC-106 可比性与日期：同项目不同单位各自成分组；未知日期不造时间点、不可画点、排在最后；人工补录的已确认结果同样计入', async () => {
  const fam = await seedFamily(h, { members: ['d-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const r = await seedDoc(h, port, 'd-me', f, {
    tag: 'AC106', patientId: p, title: '可比性报告',
    observations: [OBS('血红蛋白', '131', { unit: 'g/L', observedOn: DAY('2026-05-01') }), OBS('血红蛋白', '13.1', { unit: 'g/dL', observedOn: DAY('2026-05-01') }), OBS('血红蛋白', '135', { unit: 'g/L' })],
  });
  const list = await indicators(h, 'd-me', f, p);
  assert.deepEqual(groupList(list), [['血红蛋白', 'g/L'], ['血红蛋白', 'g/dL']], '同项目不同单位不混为一组');
  const perL = await groupResults(h, 'd-me', f, p, { name: '血红蛋白', unit: 'g/L' });
  assert.deepEqual(perL.body.results.map(pick), [
    { value: '131', numericValue: '131', observedOn: DAY('2026-05-01'), plottable: true },
    { value: '135', numericValue: '135', observedOn: null, plottable: false }, // 未知日期：observedOn 为 null，不伪造时间点；排在最后
  ]);
  assert.deepEqual(list.body.items.find(g => g.unit === 'g/L').latest, latestOf('131', '2026-05-01', r.doc, '可比性报告'), '最近一次只取有日期的');
  assert.deepEqual(list.body.items.find(g => g.unit === 'g/dL').latest, latestOf('13.1', '2026-05-01', r.doc, '可比性报告'));
  // 人工补录：直接是已确认状态，进入分组
  const manual = await createObservation(h, 'd-me', f, r.doc.id, { name: '血红蛋白', value: '140', unit: 'g/L', observedOn: DAY('2026-07-01'), page: 1 });
  ok(manual, 201);
  assert.equal(manual.body.status, 'confirmed');
  const after = await groupResults(h, 'd-me', f, p, { name: '血红蛋白', unit: 'g/L' });
  assert.deepEqual(after.body.results.map(x => [x.value, x.observedOn?.value ?? null]), [['131', '2026-05-01'], ['140', '2026-07-01'], ['135', null]]);
  assert.deepEqual((await indicators(h, 'd-me', f, p)).body.items.map(g => [g.unit, g.resultCount, g.latest.value]), [['g/L', 3, '140'], ['g/dL', 1, '13.1']]);
});

// ---------- AC-615 ----------
test('AC-615 同日多次与单个点：同日多次检查逐条保留、不求平均，顺序固定（观察值 id 升序，不按上传时间推测先后）；单个点照常给出', async () => {
  const fam = await seedFamily(h, { members: ['e-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const r = await seedDoc(h, port, 'e-me', f, { tag: 'AC615-SAME', patientId: p, title: '同日复查', observations: ['0', '1', '2', '3', '4'].map(v => OBS('同日项目', v, { observedOn: DAY('2026-06-01') })) });
  let created = r.observations.filter(o => o.name === '同日项目');
  // 逐条补录，制造各不相同的创建时间；直到 id 顺序与创建顺序不同为止
  let guard = 0;
  while (guard++ < 12) {
    const m = await createObservation(h, 'e-me', f, r.doc.id, { name: '同日项目', value: String(100 + guard), observedOn: DAY('2026-06-01'), page: 1 });
    ok(m, 201);
    created = [...created, m.body];
    if (created.some((o, i) => i > 0 && o.id < created[i - 1].id)) break;
  }
  assert.ok(guard <= 12 && created.some((o, i) => i > 0 && o.id < created[i - 1].id), '夹具：造出 id 顺序与创建顺序不同的情况');
  const res = await groupResults(h, 'e-me', f, p, { name: '同日项目' });
  ok(res, 200);
  assert.deepEqual(res.body.results.map(x => x.observationId), [...created].sort(byId).map(o => o.id), '同日多次：固定顺序为观察值 id 升序');
  sameSet(valuesOf(res), created.map(o => o.value), '逐条保留');
  assert.ok(res.body.results.every(x => x.observedOn.value === '2026-06-01' && x.plottable));
  assert.equal(res.body.truncated, false);
  // 单个点
  await seedDoc(h, port, 'e-me', f, { tag: 'AC615-ONE', patientId: p, title: '单次检查', observations: [OBS('单点项目', '42', { unit: 'u', observedOn: DAY('2026-06-02') })] });
  const one = await groupResults(h, 'e-me', f, p, { name: '单点项目', unit: 'u' });
  assert.deepEqual(one.body.results.map(pick), [{ value: '42', numericValue: '42', observedOn: DAY('2026-06-02'), plottable: true }]);
});

test('AC-615 截断：超过 1000 条时只给起始日最新的 1000 条（同日 id 较大者优先、未知日期最先截去）并标明被截断', async () => {
  const fam = await seedFamily(h, { members: ['f-me'], patients: [{ displayName: '孩子' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const day = i => DAY(new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10));
  const observations = Array.from({ length: 1200 }, (_, i) => OBS('大样本', String(i % 10), { unit: 'u', observedOn: day(i) })); // 1200 条起始日互不相同
  observations.push(OBS('大样本', '同日追加', { unit: 'u', observedOn: day(200) }), OBS('大样本', '未知一', { unit: 'u' }), OBS('大样本', '未知二', { unit: 'u' }));
  const r = await seedDoc(h, port, 'f-me', f, { tag: 'AC615-BIG', patientId: p, title: '大样本报告', observations, confirmObs: false });
  await confirmAll(h, 'f-me', f, r.doc.id, r.observations);
  const startOf = o => o.observedOn.value;
  const dated = r.observations.filter(o => o.observedOn !== null).sort((x, y) => (startOf(x) < startOf(y) ? -1 : startOf(x) > startOf(y) ? 1 : byId(x, y)));
  assert.equal(dated.length, 1201);
  const res = await groupResults(h, 'f-me', f, p, { name: '大样本', unit: 'u' });
  ok(res, 200);
  assert.equal(res.body.truncated, true, '标明被截断');
  assert.deepEqual(res.body.results.map(x => x.observationId), dated.slice(201).map(o => o.id), '未知日期最先截去，再截去最早的 200 天；第 200 天保留 id 较大者');
  assert.equal(res.body.results.length, 1000);
  assert.ok(res.body.results.every(x => x.observedOn !== null));
  assert.ok(!res.body.results.some(x => x.value.startsWith('未知')), '未知日期的结果被截去');
});
