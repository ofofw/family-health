// SLC-006 集成测试（查档搜索）：AC-601~606、AC-104 与切片「识别正文与派生数据」规则，逐条对应 specs/acceptance.json。
// 身份与数据库状态由夹具构造；识别结果（含逐页正文）由可编排端口给定——这是服务端集成层证据，不是真实登录、真机或真实 OCR 质量验收。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { startHarness, seedFamily, revoke, patientsPath, uploadContentPath } from './harness.mjs';
import {
  ScriptedPort, seedDoc, search, ok, OBS, DAY, detail, patch, remove, restore, recognize, waitTask, pageTexts, uniquePdf, newSession, link, idsIn, sleep,
  sameSet, byId, hit, versionOf, textMatch, fieldMatch,
} from './slc006-fixture.mjs';

let h;
let port;
before(async () => {
  port = new ScriptedPort();
  h = await startHarness({ recognition: port });
});
after(async () => {
  await h?.stop();
});

// ---------- AC-601 ----------
test('AC-601 按关键词和条件找到报告：五类来源各命中一次，match 标明字段，只有正文命中给出来源文件与页码', async () => {
  const fam = await seedFamily(h, { members: ['a-me', 'a-other'], patients: [{ displayName: '甲' }, { displayName: '丙' }] });
  const [jia, bing] = fam.patientIds;
  const f = fam.familyId;
  const jiaDoc = await seedDoc(h, port, 'a-me', f, { tag: 'AC601-JIA', patientId: jia, date: DAY('2026-03-05'), type: 'lab_report', title: '血常规', fileName: 'jia.pdf' });
  const yiDoc = await seedDoc(h, port, 'a-me', f, { tag: 'AC601-YI', patientId: jia, title: '匿名报告', institution: '儿童医院', fileName: 'yi.pdf' });
  const bingDoc = await seedDoc(h, port, 'a-me', f, {
    tag: 'AC601-BING', patientId: bing, title: '化验单', fileName: 'bing.pdf',
    observations: [OBS('血红蛋白', '131', { unit: 'g/L', observedOn: DAY('2026-03-01') })],
  });
  const dingText = ['第一页没有目标词', '前文 白细胞 后文'];
  const dingDoc = await seedDoc(h, port, 'a-me', f, { tag: 'AC601-DING', patientId: jia, pages: 2, title: '影像报告', type: 'imaging_report', texts: dingText, fileName: 'ding.pdf' });
  const wuDoc = await seedDoc(h, port, 'a-me', f, { tag: 'AC601-WU', title: '血常规（待归档）', type: 'other', fileName: 'wu.pdf' });
  const noneDoc = await seedDoc(h, port, 'a-me', f, { tag: 'AC601-NONE', patientId: jia, title: '尿常规', fileName: 'none.pdf' });
  assert.equal(wuDoc.doc.patientId, null, '夹具：戊应待归档');

  // 甲：标题
  const r1 = await search(h, 'a-me', f, { q: '血常规' });
  ok(r1, 200);
  sameSet(idsIn(r1), [jiaDoc.doc.id, wuDoc.doc.id], '标题含「血常规」的甲与戊各命中一次');
  assert.deepEqual(byId(r1, jiaDoc.doc.id).match, fieldMatch('title', '血常规'));
  assert.deepEqual(byId(r1, wuDoc.doc.id).match, fieldMatch('title', '血常规（待归档）'), '片段是命中字段的取值，start 是命中词在片段内的码点偏移');
  assert.equal(byId(r1, wuDoc.doc.id).patientId, null, '全家搜索结果含待归档资料');
  // 乙：已确认机构
  const r2 = await search(h, 'a-me', f, { q: '儿童医院' });
  sameSet(idsIn(r2), [yiDoc.doc.id]);
  assert.deepEqual(byId(r2, yiDoc.doc.id).match, fieldMatch('institution', '儿童医院'));
  // 丙：已确认项目名
  const r3 = await search(h, 'a-me', f, { q: '血红蛋白' });
  sameSet(idsIn(r3), [bingDoc.doc.id]);
  assert.deepEqual(byId(r3, bingDoc.doc.id).match, fieldMatch('observation', '血红蛋白'));
  // 丁：只在识别正文第 2 页
  const r4 = await search(h, 'a-me', f, { q: '白细胞' });
  sameSet(idsIn(r4), [dingDoc.doc.id]);
  assert.deepEqual(byId(r4, dingDoc.doc.id).match, textMatch(dingText[1], '白细胞', dingDoc.sourceFileId, 2), '只有正文命中给出来源文件与页码');
  // 不命中的词；无关键词的列表
  assert.deepEqual(await hit(h, 'a-me', f, { q: '不存在的词' }), []);
  const plain = await search(h, 'a-me', f, { patientId: jia });
  ok(plain, 200);
  assert.equal(plain.body.items.length, 4, '患者查报告：甲名下 4 份在档资料（乙、丁、己，以及标题就是关键词的甲）');
  assert.ok(plain.body.items.every(d => d.match === undefined), '不带关键词时没有 match');
  assert.ok(plain.body.items.every(d => d.patientId === jia), '患者查报告只含该患者的在档资料');
  assert.ok(!idsIn(plain).includes(wuDoc.doc.id), '待归档资料不进任何患者的查报告');

  // 患者档案「查报告」固定当前患者；家庭页搜索全家
  sameSet(await hit(h, 'a-me', f, { q: '血' }), [jiaDoc.doc.id, bingDoc.doc.id, wuDoc.doc.id], '全家搜索：标题、已确认项目名、待归档各命中');
  sameSet(await hit(h, 'a-me', f, { q: '血', patientId: jia }), [jiaDoc.doc.id], '患者查报告只含该患者（丙的「血红蛋白」不进甲的查报告）');
  sameSet(await hit(h, 'a-me', f, { q: '血', patientId: bing }), [bingDoc.doc.id]);
  // 类型与日期同关键词取交集
  sameSet(await hit(h, 'a-me', f, { q: '血常规', documentType: 'lab_report' }), [jiaDoc.doc.id]);
  sameSet(await hit(h, 'a-me', f, { q: '血常规', documentType: 'other' }), [wuDoc.doc.id]);
  sameSet(await hit(h, 'a-me', f, { q: '血常规', dateFrom: '2026-03-01', dateTo: '2026-03-31' }), [jiaDoc.doc.id], '未知日期的戊在给定日期端点时不命中');
  sameSet(await hit(h, 'a-me', f, { q: '血常规', unassigned: 'true' }), [wuDoc.doc.id]);
  assert.ok((await hit(h, 'a-me', f, { q: '血常规', needsReview: 'true' })).includes(wuDoc.doc.id), '待归档的戊需要复核');
  // 共同可见：另一位有效成员得到相同结果
  sameSet(await hit(h, 'a-other', f, { q: '血常规' }), [jiaDoc.doc.id, wuDoc.doc.id]);
  // 翻页：每份只出现一次，按 createdAt、id 降序，翻完为止
  const seen = [];
  let cursor;
  for (let i = 0; i < 10; i++) {
    const page = await search(h, 'a-me', f, { q: '血常规', pageSize: '1', ...(cursor ? { cursor } : {}) });
    ok(page, 200);
    seen.push(...idsIn(page));
    if (!page.body.nextCursor) break;
    cursor = page.body.nextCursor;
  }
  assert.deepEqual(seen, [wuDoc.doc.id, jiaDoc.doc.id], '两页各一条，先戊后甲');
  // 打开命中沿用当前资格检查（撤销资格见 AC-604）
  ok(await detail(h, 'a-other', f, dingDoc.doc.id), 200);
  assert.ok(!seen.includes(noneDoc.doc.id));
});

// ---------- AC-601：不区分字母大小写 ----------
test('AC-601 关键词匹配不区分字母大小写：五类来源的字面形式保持原样，片段与 start 仍按原文给出；除此之外不做归一化', async () => {
  const fam = await seedFamily(h, { members: ['k-me'], patients: [{ displayName: 'Élodie Smith' }] });
  const { familyId: f, patientIds: [p] } = fam;
  // 只有标题可命中的待归档资料，避免患者称呼抢走优先级
  const titleDoc = await seedDoc(h, port, 'k-me', f, { tag: 'AC601-K1', title: 'CT Report ABC', fileName: 'k1.pdf' });
  const instDoc = await seedDoc(h, port, 'k-me', f, { tag: 'AC601-K2', patientId: p, title: '匿名报告', institution: 'Hôpital AMBROISE', fileName: 'k2.pdf' });
  const obsDoc = await seedDoc(h, port, 'k-me', f, { tag: 'AC601-K3', patientId: p, title: '化验单', observations: [OBS('Cholesterol Total', '5.2', { unit: 'mmol/L' })], fileName: 'k3.pdf' });
  const textDoc = await seedDoc(h, port, 'k-me', f, { tag: 'AC601-K4', patientId: p, title: '影像报告', texts: ['Kinase MB Index'], fileName: 'k4.pdf' });
  const mine = async (query, expected, note) => {
    const r = await search(h, 'k-me', f, query);
    ok(r, 200);
    sameSet(idsIn(r), expected, `${note}：${JSON.stringify(query)}`);
    return r;
  };
  // 关键词的大小写与原文不同，照样命中；片段是命中字段的原文，start 是关键词在原文中的码点偏移
  let r = await mine({ q: 'ct report abc' }, [titleDoc.doc.id], '标题');
  assert.deepEqual(byId(r, titleDoc.doc.id).match, fieldMatch('title', 'CT Report ABC'));
  r = await mine({ q: 'éLODIE sm' }, [instDoc.doc.id, obsDoc.doc.id, textDoc.doc.id], '患者称呼（含拉丁大写字母 É）');
  for (const d of r.body.items) assert.deepEqual(d.match, fieldMatch('patient', 'Élodie Smith'));
  r = await mine({ q: 'hôPITAL ambroise' }, [instDoc.doc.id], '机构');
  assert.deepEqual(byId(r, instDoc.doc.id).match, fieldMatch('institution', 'Hôpital AMBROISE'));
  r = await mine({ q: 'CHOLESTEROL t' }, [obsDoc.doc.id], '已确认项目名');
  assert.deepEqual(byId(r, obsDoc.doc.id).match, fieldMatch('observation', 'Cholesterol Total'));
  r = await mine({ q: 'mb index' }, [textDoc.doc.id], '识别正文');
  assert.deepEqual(byId(r, textDoc.doc.id).match, textMatch('Kinase MB Index', 'mb index', textDoc.sourceFileId, 1), '片段保留原文大小写，start 按原文码点计');
  // 关键词首尾空白照常忽略
  r = await mine({ q: '  Mb InDeX  ' }, [textDoc.doc.id], '首尾空白与大小写混合');
  assert.deepEqual(byId(r, textDoc.doc.id).match, textMatch('Kinase MB Index', 'mb index', textDoc.sourceFileId, 1));
  // 只折叠字母大小写：不去做重音、变宽窄之类的归一化（字面子串）
  assert.deepEqual(await hit(h, 'k-me', f, { q: 'elodie' }), [], '去掉重音的写法不命中 Élodie');
  assert.deepEqual(await hit(h, 'k-me', f, { q: 'ＣＴ' }), [], '全角写法不命中半角 CT');
});

// ---------- AC-602 ----------
test('AC-602 日期区间与日期精度：资料日期按精度展开后完整落在筛选范围内才命中，结果保留原精度', async () => {
  const fam = await seedFamily(h, { members: ['d-me'], patients: [{ displayName: '甲' }] });
  const f = fam.familyId;
  const p = fam.patientIds[0];
  const month = await seedDoc(h, port, 'd-me', f, { tag: 'AC602-M', patientId: p, date: { precision: 'month', value: '2025-10' }, title: '月精度' });
  const year = await seedDoc(h, port, 'd-me', f, { tag: 'AC602-Y', patientId: p, date: { precision: 'year', value: '2025' }, title: '年精度' });
  const day = await seedDoc(h, port, 'd-me', f, { tag: 'AC602-D', patientId: p, date: DAY('2025-10-15'), title: '日精度' });
  const unknown = await seedDoc(h, port, 'd-me', f, { tag: 'AC602-N', patientId: p, title: '未知日期' });

  const only = async (query, expected, note) => {
    const r = await search(h, 'd-me', f, query);
    ok(r, 200);
    sameSet(idsIn(r), expected, note);
    assert.ok(r.body.items.every(d => d.match === undefined), '只按日期筛选不带 match');
    return r;
  };
  await only({ dateFrom: '2025-10-01', dateTo: '2025-10-31' }, [month.doc.id, day.doc.id], '第一组：月精度与日精度');
  await only({ dateFrom: '2025-10-15', dateTo: '2025-10-31' }, [day.doc.id], '第二组：月区间没有完整落入，只命中日精度');
  const third = await only({ dateFrom: '2025-01-01', dateTo: '2025-12-31' }, [year.doc.id, month.doc.id, day.doc.id], '第三组：年、月、日三份');
  assert.deepEqual(third.body.items.map(d => d.id), [day.doc.id, year.doc.id, month.doc.id], '排序仍是 createdAt、id 降序，不按日期或相关度');
  assert.deepEqual(Object.fromEntries(third.body.items.map(d => [d.id, d.date])), { [day.doc.id]: day.doc.date, [year.doc.id]: year.doc.date, [month.doc.id]: month.doc.date }, '结果保留原精度');
  await only({ dateFrom: '2025-11-01' }, [], '只传 dateFrom：10 月的月、日与 2025 整年都已结束');
  await only({ dateTo: '2025-10-31' }, [month.doc.id, day.doc.id], '只传 dateTo：年精度 2025 要到 12-31 才结束，未完整落入');
  await only({ dateTo: '2025-12-31' }, [year.doc.id, month.doc.id, day.doc.id], '只传 dateTo 到年末：三者都完整落入');
  await only({ dateFrom: '2025-10-01' }, [month.doc.id, day.doc.id], '只传 dateFrom：年精度从 1 月 1 日开始，未完整落入');
  await only({ dateFrom: '2025-01-01', dateTo: '2025-09-30' }, [], '年精度到 12 月 31 日结束，不完整落入');
  await only({ dateFrom: '2025-10-16', dateTo: '2025-12-31' }, [], '日精度 10-15 早于区间');
  await only({ dateFrom: '2024-12-31', dateTo: '2025-01-01' }, [], '年精度 2025 跨到 12-31，不完整落入');
  await only({ dateFrom: '2025-10-01', dateTo: '2025-10-15' }, [day.doc.id], '日精度当天落在区间内；月精度到 10-31，不完整落入');
  assert.equal((await search(h, 'd-me', f, { patientId: p })).body.items.length, 4, '夹具：四份都在档');
  // 未知日期：给定任一端都不命中
  for (const query of [{ dateFrom: '2025-01-01' }, { dateTo: '2025-12-31' }, { dateFrom: '2025-01-01', dateTo: '2025-12-31' }]) {
    assert.equal((await hit(h, 'd-me', f, query)).includes(unknown.doc.id), false, `未知日期在 ${JSON.stringify(query)} 不命中`);
  }
  // 与关键词、类型组合
  const combo = async (query, expected, note) => {
    const r = await search(h, 'd-me', f, query);
    ok(r, 200, note);
    sameSet(idsIn(r), expected, note);
    assert.ok(r.body.items.every(d => d.match?.field === 'title'), '关键词与日期组合：仍带 match');
    return r;
  };
  await combo({ q: '精度', dateFrom: '2025-10-01', dateTo: '2025-10-31' }, [month.doc.id, day.doc.id], '关键词与日期取交集');
  await combo({ q: '精度', dateFrom: '2025-10-15', dateTo: '2025-10-15' }, [day.doc.id], '关键词与单日区间取交集');
  await only({ dateFrom: '2025-10-01', dateTo: '2025-10-31', documentType: 'other' }, [], '类型与日期取交集（夹具资料都不是 other）');
  // dateFrom 晚于 dateTo
  const bad = await search(h, 'd-me', f, { dateFrom: '2025-11-01', dateTo: '2025-10-31' });
  ok(bad, 422);
  assert.deepEqual(bad.body.violations, [{ field: 'dateFrom', reason: 'invalid' }]);
});

// ---------- AC-603 ----------
test('AC-603 跨家庭不泄露：同关键词、同名患者、他家庭的患者 ID 与游标', async () => {
  const a = await seedFamily(h, { members: ['x-a'], patients: [{ displayName: '小明' }] });
  const b = await seedFamily(h, { members: ['x-b'], patients: [{ displayName: '小明' }] });
  // 关键词只出现在 B 的资料识别正文与已确认项目名里
  const bDoc = await seedDoc(h, port, 'x-b', b.familyId, {
    tag: 'AC603-B', patientId: b.patientIds[0], title: 'B 的报告', texts: ['乙家的私密词'], observations: [OBS('私密项目', '1')],
  });
  const bDoc2 = await seedDoc(h, port, 'x-b', b.familyId, { tag: 'AC603-B2', patientId: b.patientIds[0], title: 'B 的第二份报告' });
  const aDoc = await seedDoc(h, port, 'x-a', a.familyId, { tag: 'AC603-A', patientId: a.patientIds[0], title: 'A 的报告' });
  // A 的成员搜自己的家庭：不透露 B 的资料、片段、数量
  const r = await search(h, 'x-a', a.familyId, { q: '私密' });
  ok(r, 200);
  assert.deepEqual(r.body.items, []);
  assert.equal(r.body.nextCursor, null);
  sameSet(await hit(h, 'x-a', a.familyId, { q: '报告' }), [aDoc.doc.id], '同关键词「报告」只返回本家庭的资料');
  // 对 A 的家庭使用 B 的患者 ID 或游标
  const notFound = await search(h, 'x-a', a.familyId, { patientId: b.patientIds[0], q: '私密' });
  ok(notFound, 404, '他家庭患者 ID 用于 A 的家庭');
  assert.equal(notFound.body.code, 'NOT_FOUND');
  const bFirst = await search(h, 'x-b', b.familyId, { q: '报告', pageSize: '1' });
  assert.ok(bFirst.body.nextCursor, '夹具：B 家庭应有两页');
  const crossFamily = await search(h, 'x-a', a.familyId, { q: '报告', pageSize: '1', cursor: bFirst.body.nextCursor });
  ok(crossFamily, 422, 'B 签发的游标用于 A 的家庭');
  assert.deepEqual(crossFamily.body.violations, [{ field: 'cursor', reason: 'invalid' }]);
  sameSet(idsIn(await search(h, 'x-b', b.familyId, { q: '报告', pageSize: '1', cursor: bFirst.body.nextCursor })), [bDoc.doc.id, bDoc2.doc.id].filter(id => id !== idsIn(bFirst)[0]), 'B 自己用自己的游标：第二页是另一份');
  // A 的患者 ID 用于 B 的家庭路径同样 404
  ok(await search(h, 'x-b', b.familyId, { patientId: a.patientIds[0] }), 404);
  assert.equal(bDoc.doc.familyId, b.familyId);
});

// ---------- AC-604 ----------
test('AC-604 撤销资格后的翻页与打开：一律 404，同一结构，不返回资料、片段或趋势点', async () => {
  const fam = await seedFamily(h, { members: ['r-me'], patients: [{ displayName: '甲' }] });
  const f = fam.familyId;
  const p = fam.patientIds[0];
  const d1 = await seedDoc(h, port, 'r-me', f, { tag: 'AC604-1', patientId: p, title: '撤销资格', texts: ['正文里的目标词'], observations: [OBS('肌酐', '80', { unit: 'μmol/L', observedOn: DAY('2026-01-05') })] });
  await seedDoc(h, port, 'r-me', f, { tag: 'AC604-2', patientId: p, title: '撤销资格 二', texts: ['第二份里的目标词'] });
  const first = await search(h, 'r-me', f, { q: '目标词', pageSize: '1' });
  ok(first, 200);
  assert.equal(first.body.items[0].match.field, 'page_text');
  assert.ok(first.body.nextCursor, '夹具：应有下一页');
  const indicators = `/families/${f}/patients/${p}/indicator-results?name=${encodeURIComponent('肌酐')}&unit=${encodeURIComponent('μmol/L')}`;
  ok(await h.api('GET', indicators, { as: 'r-me' }), 200);

  await revoke(h, f, h.account('r-me'));
  const page2 = await search(h, 'r-me', f, { q: '目标词', pageSize: '1', cursor: first.body.nextCursor });
  ok(page2, 404, '撤销后翻页');
  const open = await detail(h, 'r-me', f, d1.doc.id);
  ok(open, 404, '撤销后打开命中的资料');
  const again = await search(h, 'r-me', f, { q: '目标词' });
  ok(again, 404, '撤销后重新搜索');
  const ind = await h.api('GET', indicators, { as: 'r-me' });
  ok(ind, 404, '撤销后再查指标');
  for (const r of [page2, open, again, ind]) {
    assert.equal(r.body.code, 'NOT_FOUND');
    assert.deepEqual(Object.keys(r.body).sort(), ['code', 'message', 'requestId'], '同一结构');
    assert.equal(r.text.includes('目标词'), false, '不返回片段');
    assert.equal(r.text.includes('肌酐'), false, '不返回趋势点');
  }
});

// ---------- AC-605 ----------
test('AC-605 重复资料的命中：每份最多一次且只取最高优先级，默认不返回折叠副本，includeDuplicates 时副本独立命中', async () => {
  const fam = await seedFamily(h, { members: ['p-me'], patients: [{ displayName: '甲' }, { displayName: 'Kw患者' }] });
  const f = fam.familyId;
  const [jia, kwPatient] = fam.patientIds;
  // 主资料两页且多个来源同时命中
  const primary = await seedDoc(h, port, 'p-me', f, {
    tag: 'AC605-P', patientId: kwPatient, pages: 2, title: 'Kw标题', institution: 'Kw医院', texts: ['第一页 Kw 正文', '第二页 Kw 正文'],
    observations: [OBS('Kw项目', '1'), OBS('Kw项目二', '2', { page: 2 })],
  });
  const p1 = await search(h, 'p-me', f, { q: 'Kw' });
  assert.deepEqual(byId(p1, primary.doc.id).match, fieldMatch('title', 'Kw标题'), 'match 只取最高优先级的一处（标题 > 患者称呼 > 机构 > 项目名 > 正文）');
  assert.equal(p1.body.items.filter(d => d.id === primary.doc.id).length, 1, '一份资料最多出现一次');
  // 另一报告：主件不命中，只有它折叠的副本命中
  const main = await seedDoc(h, port, 'p-me', f, { tag: 'AC605-M', patientId: jia, title: '普通报告' });
  const copy = await seedDoc(h, port, 'p-me', f, { tag: 'AC605-C', patientId: jia, title: 'Kw副本', texts: ['副本自己的文件正文 Kw'] });
  const l = await link(h, 'p-me', f, main.doc.id, { duplicateDocumentId: copy.doc.id, expectedVersion: main.doc.version, expectedDuplicateVersion: copy.doc.version });
  ok(l, 201);
  sameSet(await hit(h, 'p-me', f, { q: '普通' }), [main.doc.id], '主件自身命中时正常返回');
  let r = await search(h, 'p-me', f, { q: 'Kw' });
  assert.ok(!idsIn(r).includes(copy.doc.id), '默认：仅副本命中的报告不出现');
  assert.ok(!idsIn(r).includes(main.doc.id), '主件不含关键词，不因副本命中而被带出');
  sameSet(idsIn(r), [primary.doc.id]);
  const withDup = await search(h, 'p-me', f, { q: 'Kw', includeDuplicates: 'true' });
  assert.equal(withDup.body.items.filter(d => d.id === copy.doc.id).length, 1, 'includeDuplicates=true 时副本独立命中且只返回一次');
  assert.deepEqual(byId(withDup, copy.doc.id).match, fieldMatch('title', 'Kw副本'));
  const copyText = await search(h, 'p-me', f, { q: '副本自己的文件', includeDuplicates: 'true' });
  assert.deepEqual(copyText.body.items.map(d => d.match), [textMatch('副本自己的文件正文 Kw', '副本自己的文件', copy.sourceFileId, 1)], '片段只来自该副本自己关联的文件与页段');
  assert.equal((await hit(h, 'p-me', f, { q: '副本自己的文件' })).length, 0, '默认不带副本时正文命中也不出现');
  // 不带搜索条件的列表与回收站行为与此前一致
  const plain = await search(h, 'p-me', f, { patientId: jia });
  sameSet(plain.body.items.map(d => d.id), [main.doc.id], '默认列表仍过滤折叠副本');
  assert.deepEqual(plain.body.items[0].duplicates.map(x => x.documentId), [copy.doc.id], '主件带副本列表');
  assert.ok(plain.body.items.every(d => d.match === undefined));
  sameSet((await search(h, 'p-me', f, { patientId: jia, includeDuplicates: 'true' })).body.items.map(d => d.id), [main.doc.id, copy.doc.id]);
  ok(await remove(h, 'p-me', f, copy.doc.id, await versionOf(h, 'p-me', f, copy.doc.id)), 200);
  const trash = await search(h, 'p-me', f, { status: 'deleted' });
  sameSet(trash.body.items.map(d => d.id), [copy.doc.id], '回收站列表行为不变');
  assert.ok(trash.body.items.every(d => d.match === undefined));
  assert.equal(trash.body.items[0].duplicateOf, null, '删除解除重复关联（INV-007）：回收站里的副本不再指向主件');
  assert.deepEqual((await search(h, 'p-me', f, { patientId: jia })).body.items[0].duplicates, [], '主件的副本列表随之清空');
});

// ---------- AC-606 ----------
test('AC-606 搜索参数校验：四类 422、游标绑定条件、% 与 _ 按普通字符', async () => {
  const fam = await seedFamily(h, { members: ['v-me'], patients: [{ displayName: '甲' }] });
  const f = fam.familyId;
  const p = fam.patientIds[0];
  const c1 = await seedDoc(h, port, 'v-me', f, { tag: 'AC606-C1', patientId: p, title: '游标一', date: DAY('2026-01-01') });
  const c2 = await seedDoc(h, port, 'v-me', f, { tag: 'AC606-C2', patientId: p, title: '游标二', date: DAY('2026-01-02') });
  // 这两份更新但不命中「游标」：关键词路径的页大小不能被不命中的候选行占掉
  const pct = await seedDoc(h, port, 'v-me', f, { tag: 'AC606-PCT', patientId: p, title: '阳性率 100%_合格 报告' });
  await seedDoc(h, port, 'v-me', f, { tag: 'AC606-PLAIN', patientId: p, title: '阳性率报告' });
  const v = async (query, expected, note) => {
    const r = await search(h, 'v-me', f, query);
    ok(r, 422, note);
    assert.equal(r.body.code, 'VALIDATION_FAILED', note);
    assert.deepEqual(r.body.violations, expected, note);
    assert.equal(r.text.includes('阳性率'), false, '422 不返回数据');
  };
  // q 超过 120 个字符（按码点计）
  await v({ q: '字'.repeat(121) }, [{ field: 'q', reason: 'too_long' }], 'q 121 码点');
  await v({ q: '😀'.repeat(121) }, [{ field: 'q', reason: 'too_long' }], 'q 121 个 Emoji（码点计，不是 UTF-16 单元）');
  ok(await search(h, 'v-me', f, { q: '字'.repeat(120) }), 200, 'q 120 码点合法');
  ok(await search(h, 'v-me', f, { q: '😀'.repeat(120) }), 200, 'q 120 个 Emoji 合法');
  // 非法日期
  await v({ dateFrom: '2026/03/01' }, [{ field: 'dateFrom', reason: 'invalid' }], 'dateFrom 格式非法');
  await v({ dateFrom: '2026-13-01' }, [{ field: 'dateFrom', reason: 'invalid' }], 'dateFrom 月份非法');
  await v({ dateTo: '2026-02-30' }, [{ field: 'dateTo', reason: 'invalid' }], 'dateTo 不是真实日历日期');
  await v({ dateTo: '2026-02-29' }, [{ field: 'dateTo', reason: 'invalid' }], '2026 不是闰年');
  ok(await search(h, 'v-me', f, { dateTo: '2024-02-29' }), 200, '闰年 2 月 29 日合法');
  // dateFrom 晚于 dateTo
  await v({ dateFrom: '2026-05-01', dateTo: '2026-01-01' }, [{ field: 'dateFrom', reason: 'invalid' }], 'dateFrom 晚于 dateTo');
  // 搜索条件与 status=deleted 并用
  await v({ q: '报告', status: 'deleted' }, [{ field: 'q', reason: 'invalid' }], '关键词与回收站并用');
  await v({ dateFrom: '2026-01-01', status: 'deleted' }, [{ field: 'dateFrom', reason: 'invalid' }], '日期与回收站并用');
  await v({ dateTo: '2026-01-01', status: 'deleted' }, [{ field: 'dateTo', reason: 'invalid' }], '日期与回收站并用');
  // 其他参数
  await v([['q', '报告'], ['q', '游标']], [{ field: 'q', reason: 'invalid' }], 'q 重复');
  await v({ dateFrom: '' }, [{ field: 'dateFrom', reason: 'required' }], 'dateFrom 空串');
  await v({ q: '报告', pageSize: '0' }, [{ field: 'pageSize', reason: 'out_of_range' }], 'pageSize 0');
  await v({ q: '报告', pageSize: '101' }, [{ field: 'pageSize', reason: 'out_of_range' }], 'pageSize 101');
  await v({ q: '报告', pageSize: 'abc' }, [{ field: 'pageSize', reason: 'invalid' }], 'pageSize 非数字');
  await v({ q: '报告', includeDuplicates: 'yes' }, [{ field: 'includeDuplicates', reason: 'invalid' }], '布尔参数只接受 true/false');
  await v({ patientId: 'not-a-uuid' }, [{ field: 'patientId', reason: 'invalid' }], 'patientId 非 uuid');
  // 改条件后复用旧游标
  const first = await search(h, 'v-me', f, { q: '游标', pageSize: '1' });
  ok(first, 200);
  const cur = first.body.nextCursor;
  assert.ok(cur, '还有下一页');
  sameSet(idsIn(await search(h, 'v-me', f, { q: '游标', pageSize: '1', cursor: cur })), [c1.doc.id], '同条件翻页');
  await v({ q: '报告', pageSize: '1', cursor: cur }, [{ field: 'cursor', reason: 'invalid' }], '换了关键词');
  await v({ q: '游标', pageSize: '2', cursor: cur }, [{ field: 'cursor', reason: 'invalid' }], '换了页大小');
  await v({ q: '游标', pageSize: '1', cursor: cur, dateFrom: '2026-01-01' }, [{ field: 'cursor', reason: 'invalid' }], '加了日期下端');
  await v({ q: '游标', pageSize: '1', cursor: cur, documentType: 'lab_report' }, [{ field: 'cursor', reason: 'invalid' }], '加了类型');
  await v({ q: '游标', pageSize: '1', cursor: cur, patientId: p }, [{ field: 'cursor', reason: 'invalid' }], '加了患者');
  await v({ q: '游标', pageSize: '1', cursor: cur, includeDuplicates: 'true' }, [{ field: 'cursor', reason: 'invalid' }], '加了副本开关');
  await v({ q: '游标', pageSize: '1', cursor: cur + 'x' }, [{ field: 'cursor', reason: 'invalid' }], '篡改游标');
  await v({ q: '游标', pageSize: '1', cursor: 'bm90LWEtY3Vyc29y' }, [{ field: 'cursor', reason: 'invalid' }], '垃圾游标');
  const patients = await h.api('GET', patientsPath(f), { as: 'v-me' });
  ok(patients, 200);
  // 日期游标同样绑定条件
  const dFirst = await search(h, 'v-me', f, { dateFrom: '2000-01-01', pageSize: '1' });
  assert.ok(dFirst.body.nextCursor);
  await v({ dateFrom: '2000-01-02', pageSize: '1', cursor: dFirst.body.nextCursor }, [{ field: 'cursor', reason: 'invalid' }], '换了 dateFrom');
  await v({ pageSize: '1', cursor: dFirst.body.nextCursor }, [{ field: 'cursor', reason: 'invalid' }], '去掉日期条件');
  // % 与 _ 按普通字符
  sameSet(await hit(h, 'v-me', f, { q: '%' }), [pct.doc.id], '% 不是通配符：只有标题真的含 % 的资料命中');
  sameSet(await hit(h, 'v-me', f, { q: '_' }), [pct.doc.id], '_ 不是通配符');
  sameSet(await hit(h, 'v-me', f, { q: '100%_合' }), [pct.doc.id], '% 与 _ 相邻也按字面匹配');
  assert.deepEqual(byId(await search(h, 'v-me', f, { q: '%_合' }), pct.doc.id).match, { ...fieldMatch('title', '阳性率 100%_合格 报告'), start: 7 });
  sameSet(await hit(h, 'v-me', f, { q: "' OR '1'='1" }), [], '引号与等号按字面处理，不触发数据库错误');
  sameSet(await hit(h, 'v-me', f, { q: '\\' }), [], '反斜杠按字面处理');
  // q 去除首尾空白后为空视为未传
  const unfiltered = (await search(h, 'v-me', f, {})).body.items.map(d => d.id);
  assert.equal(unfiltered.length, 4, '夹具：本家庭四份');
  for (const q of ['   ', '']) {
    const blank = await search(h, 'v-me', f, { q });
    ok(blank, 200);
    sameSet(idsIn(blank), unfiltered, '空白 q 等同未传');
    assert.ok(blank.body.items.every(d => d.match === undefined));
  }
  sameSet(await hit(h, 'v-me', f, { q: '  游标  ' }), [c1.doc.id, c2.doc.id], 'q 去除首尾空白后匹配');
});

// ---------- AC-104 ----------
test('AC-104 搜索删除传播：删除后退出搜索且旧后台任务写回不复活；改归属后按新归属可查', async () => {
  const fam = await seedFamily(h, { members: ['e-me'], patients: [{ displayName: '甲' }, { displayName: 'Kw患者乙' }] });
  const f = fam.familyId;
  const [jia, yi] = fam.patientIds;
  // 排队中的识别任务：端口在测试放行前不返回
  let release;
  const gate = new Promise(r => {
    release = r;
  });
  const f1 = uniquePdf('AC104-LATE');
  port.plan(f1.sha256, async input => {
    await gate; // 放行前不返回：任务停在执行中
    return { fields: {}, observations: [], pages: [{ sourceFileId: input.sources[0].sourceFileId, page: 1, text: '晚到任务写入的正文目标词' }] };
  });
  const created = await newSession(h, { as: 'e-me', familyId: f, bytes: f1.bytes, mediaType: f1.mediaType, fileName: 'late.pdf', patientId: jia });
  ok(created, 201);
  const up = await h.api('PUT', uploadContentPath(f, created.body.id), { as: 'e-me', bytes: f1.bytes, contentType: f1.mediaType });
  ok(up, 200);
  const late = up.body.document;
  ok(await patch(h, 'e-me', f, late.id, { expectedVersion: late.version, title: '索引后的标题' }), 200);
  const req1 = await recognize(h, 'e-me', f, late.id);
  ok(req1, 201);
  const before = port.inputs.length;
  while (port.inputs.length === before) await sleep(5);
  // 资料已索引（标题可搜），之后删除
  sameSet(await hit(h, 'e-me', f, { q: '索引后的标题' }), [late.id], '删除前标题可搜');
  assert.deepEqual(await hit(h, 'e-me', f, { q: '目标词' }), [], '任务尚未写回：正文还搜不到');
  const del = await remove(h, 'e-me', f, late.id, await versionOf(h, 'e-me', f, late.id));
  ok(del, 200);
  const trashedVersion = del.body.version; // 回收站里的资料详情 404，版本取删除响应
  release();
  const t = await waitTask(h, req1.body.id);
  assert.equal(t.status, 'failed');
  assert.equal(t.failure_reason, 'document_deleted', '资料已删除：任务结果整体丢弃');
  assert.deepEqual(await pageTexts(h, late.id), [], '被丢弃的任务不写正文');
  assert.deepEqual(await hit(h, 'e-me', f, { q: '目标词' }), [], '已删除的资料不因旧任务完成而重新可搜');
  assert.deepEqual(await hit(h, 'e-me', f, { q: '索引后的标题' }), []);
  ok(await restore(h, 'e-me', f, late.id, trashedVersion), 200);
  sameSet(await hit(h, 'e-me', f, { q: '索引后的标题' }), [late.id], '恢复后标题重新可搜');
  assert.deepEqual(await hit(h, 'e-me', f, { q: '目标词' }), [], '被丢弃的正文不会在恢复后出现');
  // 改归属：甲 → 乙，按乙的称呼可搜到它；甲不再包含；甲翻到后续页时也不含它
  const doc = await seedDoc(h, port, 'e-me', f, { tag: 'AC104-MOVE', patientId: jia, title: '复查报告' });
  // 甲在改归属前取得的游标（甲此时两份，首页是较新的复查报告）：翻页时不会带出已不属于自己的资料
  const jiaFirst = await search(h, 'e-me', f, { patientId: jia, pageSize: '1' });
  assert.ok(jiaFirst.body.nextCursor, '夹具：甲至少两份');
  sameSet(idsIn(jiaFirst), [doc.doc.id], '夹具：首页是较新的复查报告');
  assert.deepEqual(await hit(h, 'e-me', f, { q: 'Kw患者乙' }), []);
  const moved = await patch(h, 'e-me', f, doc.doc.id, { expectedVersion: doc.doc.version, patient: { action: 'set', value: yi } });
  ok(moved, 200);
  const byName = await search(h, 'e-me', f, { q: 'Kw患者乙' });
  sameSet(idsIn(byName), [doc.doc.id], '改归属后按新患者的称呼命中');
  assert.deepEqual(byName.body.items[0].match, fieldMatch('patient', 'Kw患者乙'));
  assert.deepEqual(await hit(h, 'e-me', f, { q: '复查', patientId: jia }), [], '甲的查报告不再包含它');
  sameSet(await hit(h, 'e-me', f, { q: '复查', patientId: yi }), [doc.doc.id]);
  // 第二页本应是 late：它也改归乙后，旧游标的后续页为空（不带出已不属于自己的资料）
  ok(await patch(h, 'e-me', f, late.id, { expectedVersion: await versionOf(h, 'e-me', f, late.id), patient: { action: 'set', value: yi } }), 200);
  const jiaPage2 = await search(h, 'e-me', f, { patientId: jia, pageSize: '1', cursor: jiaFirst.body.nextCursor });
  ok(jiaPage2, 200);
  assert.deepEqual(idsIn(jiaPage2), [], '旧游标的后续页不含已改归属的资料');
  assert.ok(jiaPage2.body.items.every(d => d.patientId === jia));
  const back = await patch(h, 'e-me', f, doc.doc.id, { expectedVersion: moved.body.version, patient: { action: 'set', value: jia } });
  ok(back, 200);
  assert.deepEqual(await hit(h, 'e-me', f, { q: 'Kw患者乙' }), [late.id], '改回后恢复：只剩仍是乙的那份');
  sameSet(await hit(h, 'e-me', f, { q: '复查', patientId: jia }), [doc.doc.id]);
});
