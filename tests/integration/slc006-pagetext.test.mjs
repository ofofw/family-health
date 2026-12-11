// SLC-006 集成测试（识别正文与派生数据）：切片「识别正文与派生数据」一节的规则 (a)~(d)，对应 INV-007。
// 逐页正文由可编排端口给定；这是服务端集成层证据，不是真实登录、真机或真实 OCR 质量验收。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { purgeDueDocuments } from '../../services/api/dist/maintenance/purge.js';
import { startHarness, seedFamily } from './harness.mjs';
import {
  ScriptedPort, seedDoc, uploadDoc, search, ok, OBS, detail, patch, remove, restore, recognize, waitTask, pageTexts, uniquePdf, sleep,
  sameSet, hit, versionOf, textMatch, window,
} from './slc006-fixture.mjs';

/** 资料版本前进后才能再次发起识别（同资料同版本只允许一个未完成任务）：把标题原样再写一次即可。 */
async function rerecognize(h, as, familyId, id) {
  const d = (await detail(h, as, familyId, id)).body;
  ok(await patch(h, as, familyId, id, { expectedVersion: d.version, title: d.title }), 200, '版本前进');
  const t = await recognize(h, as, familyId, id);
  ok(t, 201);
  return waitTask(h, t.body.id);
}
const textsOf = async (h, id) => (await pageTexts(h, id)).map(r => r.text);

let h;
let port;
before(async () => {
  port = new ScriptedPort();
  h = await startHarness({ recognition: port });
});
after(async () => {
  await h?.stop();
});

// ---------- 规则 (c) 与「整体替换」 ----------
test('未提供正文的识别只按元数据命中；重新识别写回后扩展可搜范围，同一次结果整体替换此前正文', async () => {
  const fam = await seedFamily(h, { members: ['t-me'], patients: [{ displayName: '甲' }] });
  const { familyId: f, patientIds: [p] } = fam;
  // 旧适配器：识别结果不带 pages
  const doc = await seedDoc(h, port, 't-me', f, { tag: 'PT1', patientId: p, pages: 2, title: '旧报告', observations: [OBS('旧项目', '1')] });
  assert.deepEqual(await textsOf(h, doc.doc.id), [], '没有正文可写');
  sameSet(await hit(h, 't-me', f, { q: '旧报告' }), [doc.doc.id], '仍按标题命中');
  sameSet(await hit(h, 't-me', f, { q: '旧项目' }), [doc.doc.id], '已确认项目名照常命中');
  assert.deepEqual(await hit(h, 't-me', f, { q: '第一次' }), [], '正文关键词搜不到：可搜范围不凭空扩展');

  // 重新识别（版本前进后）：带两页正文
  const pagesOf = (...texts) => input => ({ fields: {}, observations: [], pages: texts.map((text, i) => ({ sourceFileId: input.sources[0].sourceFileId, page: i + 1, text })) });
  port.plan(doc.file.sha256, pagesOf('第一次正文 旧词甲', '第二页 旧词乙'));
  const t2 = await rerecognize(h, 't-me', f, doc.doc.id);
  assert.equal(t2.status, 'complete');
  const rows = await pageTexts(h, doc.doc.id);
  assert.deepEqual(rows.map(r => [r.page, r.source_file_id, r.task_id]), [[1, doc.sourceFileId, t2.id], [2, doc.sourceFileId, t2.id]], '正文记录所属资料、来源文件、页码与识别任务');
  const r2 = await search(h, 't-me', f, { q: '旧词' });
  sameSet(r2.body.items.map(d => d.id), [doc.doc.id], '一份资料最多一条');
  assert.deepEqual(r2.body.items[0].match, textMatch('第一次正文 旧词甲', '旧词', doc.sourceFileId, 1), '同一来源多处命中取第一处（第 1 页）');
  assert.deepEqual((await search(h, 't-me', f, { q: '旧词乙' })).body.items[0].match, textMatch('第二页 旧词乙', '旧词乙', doc.sourceFileId, 2));
  sameSet(await hit(h, 't-me', f, { q: '旧项目' }), [doc.doc.id], '已确认观察值不被重新识别清除');

  // 再次识别：只有第 1 页且内容不同 → 整体替换，不按页合并
  port.plan(doc.file.sha256, pagesOf('第三次正文 新词'));
  const t3 = await rerecognize(h, 't-me', f, doc.doc.id);
  assert.equal(t3.status, 'complete');
  assert.deepEqual((await pageTexts(h, doc.doc.id)).map(r => [r.page, r.task_id, r.text]), [[1, t3.id, '第三次正文 新词']], '此前的正文被整体替换');
  const kept = await pageTexts(h, doc.doc.id);
  assert.deepEqual(await hit(h, 't-me', f, { q: '旧词甲' }), [], '旧正文不再可搜');
  assert.deepEqual(await hit(h, 't-me', f, { q: '旧词乙' }), [], '未出现在本次结果里的页也不保留');
  sameSet(await hit(h, 't-me', f, { q: '新词' }), [doc.doc.id]);

  // 适配器又没有提供正文：没有可写入的正文，原有正文不动（元数据与已有正文照常可搜）
  port.plan(doc.file.sha256, { fields: {}, observations: [] });
  const t4 = await rerecognize(h, 't-me', f, doc.doc.id);
  assert.equal(t4.status, 'complete');
  assert.deepEqual(await pageTexts(h, doc.doc.id), kept, '未提供正文时此前的正文原样保留');
  sameSet(await hit(h, 't-me', f, { q: '新词' }), [doc.doc.id]);
});

// ---------- 「片段只从该资料自己关联的原件及其引用的页段中截取」 ----------
test('共享原件：片段只从该资料自己关联的原件及其引用的页段中截取，共享文件的其他页绝不出现', async () => {
  const fam = await seedFamily(h, { members: ['s-me'], patients: [{ displayName: '甲' }] });
  const { familyId: f, patientIds: [p] } = fam;
  // 乙资料：三页原件，第 1、2 页都有「重复词」，第 3 页有「目标词」
  const own = await seedDoc(h, port, 's-me', f, { tag: 'PT2-OWN', patientId: p, pages: 3, title: '三页原件', texts: ['第一页 重复词', '第二页 重复词', '第三页 目标词 自己的'] });
  // 甲资料只引用同一原件的第 2 页。首版没有「从同一文件拆出多份资料」的操作，这种引用关系由夹具直接写入
  const ref = await seedDoc(h, port, 's-me', f, { tag: 'PT2-REF', patientId: p, title: '只引用第2页' });
  await h.pool.query(`insert into document_sources (document_id, source_file_id, page_from, page_to) values ($1, $2, 2, 2)`, [ref.doc.id, own.sourceFileId]);
  await h.pool.query(
    `insert into document_page_texts (document_id, source_file_id, page, text) values ($1, $2, 2, $3), ($1, $2, 3, $4)`,
    [ref.doc.id, own.sourceFileId, '引用页段内 目标词 再次 目标词', '页段之外 目标词'],
  );

  const r = await search(h, 's-me', f, { q: '目标词' });
  sameSet(r.body.items.map(d => d.id), [ref.doc.id, own.doc.id]);
  assert.deepEqual(
    r.body.items.find(d => d.id === ref.doc.id).match,
    { field: 'page_text', ...window('引用页段内 目标词 再次 目标词', '目标词'), sourceFileId: own.sourceFileId, page: 2 },
    '甲资料只从自己引用的第 2 页截取（片段 40 个码点，命中词前最多 60 个码点），同页多处命中取第一处',
  );
  assert.deepEqual(r.body.items.find(d => d.id === own.doc.id).match, textMatch('第三页 目标词 自己的', '目标词', own.sourceFileId, 3), '乙资料命中自己的第 3 页');
  // 只出现在页段之外那一页的词不会带出甲资料
  assert.deepEqual(await hit(h, 's-me', f, { q: '页段之外' }), [], '引用页段之外的页不参与匹配');
  sameSet(await hit(h, 's-me', f, { q: '引用页段内' }), [ref.doc.id], '引用页段内的页可搜');
  // 同一资料多个来源页命中：按页序取第一处
  const dup = await search(h, 's-me', f, { q: '重复词' });
  sameSet(dup.body.items.map(d => d.id), [own.doc.id], '甲资料没有这个页段的正文');
  assert.deepEqual(dup.body.items[0].match, textMatch('第一页 重复词', '重复词', own.sourceFileId, 1), '多页命中取页序最前的一页');
});

// ---------- 不合规的正文：整个识别结果判为适配器故障 ----------
test('页码越界、低于引用页段起点、同页重复、超过 20000 码点或来源不属于本资料：整个识别结果判为适配器故障，不写任何一行，此前的正文不动', async () => {
  const fam = await seedFamily(h, { members: ['u-me'], patients: [{ displayName: '甲' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const own = input => input.sources[0].sourceFileId;
  // 每种只违反一条规则，其余保持合规：name 名称；plan 识别结果的编排；leaks 这次结果里不该落库的正文片段；
  // pages 资料页数；narrow 把资料对该原件的引用缩到第 2 页起（共享原件的引用页段，首版由夹具直接写入）。
  const cases = [
    { name: '页码越界', plan: input => ({ fields: {}, observations: [OBS('越界项目', '1')], pages: [{ sourceFileId: own(input), page: 2, text: '越界页的正文' }] }), leaks: ['越界页的正文'] },
    {
      name: '同页重复',
      plan: input => ({ fields: {}, observations: [OBS('重复项目', '1')], pages: [{ sourceFileId: own(input), page: 1, text: '重复的第一份' }, { sourceFileId: own(input), page: 1, text: '重复的第二份' }] }),
      leaks: ['重复的第一份', '重复的第二份'],
    },
    { name: '超过 20000 码点', plan: input => ({ fields: {}, observations: [OBS('超长项目', '1')], pages: [{ sourceFileId: own(input), page: 1, text: '超长的正文' + '字'.repeat(20000) }] }), leaks: ['超长的正文'] },
    { name: '来源不属于本资料', plan: () => ({ fields: {}, observations: [OBS('他源项目', '1')], pages: [{ sourceFileId: randomUUID(), page: 1, text: '别的文件的正文' }] }), leaks: ['别的文件的正文'] },
    {
      name: '页码低于引用页段起点',
      pages: 3,
      narrow: true,
      plan: input => ({ fields: {}, observations: [OBS('页段之前项目', '1')], pages: [{ sourceFileId: own(input), page: 1, text: '页段之前的正文' }] }),
      leaks: ['页段之前的正文'],
    },
  ];
  // 对照组：与下面各条同一形状的合规结果（自己的原件、落在引用页段内的一页、20000 码点以内、同页只出现一次）照常写入并可搜。
  // 没有它，下面任何一种失败都可能来自编排方式本身而不是被违反的那条规则。
  const fine = await seedDoc(h, port, 'u-me', f, { tag: 'PT3-对照', patientId: p, title: '合规的对照' });
  port.plan(fine.file.sha256, input => ({ fields: {}, observations: [OBS('对照项目', '1')], pages: [{ sourceFileId: own(input), page: 1, text: '对照的正文' }] }));
  assert.equal((await rerecognize(h, 'u-me', f, fine.doc.id)).status, 'complete', '对照组：同一形状的合规结果照常完成');
  assert.deepEqual((await detail(h, 'u-me', f, fine.doc.id)).body.observations.map(o => o.name), ['对照项目']);
  assert.deepEqual(await textsOf(h, fine.doc.id), ['对照的正文']);
  sameSet(await hit(h, 'u-me', f, { q: '对照的正文' }), [fine.doc.id]);
  for (const c of cases) {
    const { name, plan, leaks } = c;
    const pages = c.pages ?? 1;
    const keep = `留存词${name}`; // 每份资料此前的正文用不同的词，避免命中前面几份
    // 末页承载「此前的正文」：引用页段被缩到第 2 页起的那份，末页仍在页段之内
    const texts = Array.from({ length: pages }, (_, i) => (i === pages - 1 ? `此前的正文 ${keep}` : `第${i + 1}页的留存${name}`));
    const doc = await seedDoc(h, port, 'u-me', f, { tag: `PT3-${name}`, patientId: p, pages, title: `不合规之前 ${name}`, texts });
    if (c.narrow) await h.pool.query(`update document_sources set page_from = 2, page_to = $2 where document_id = $1`, [doc.doc.id, pages]);
    port.plan(doc.file.sha256, plan);
    const t = await rerecognize(h, 'u-me', f, doc.doc.id);
    assert.equal(t.status, 'failed', `${name}：任务失败`);
    assert.equal(t.failure_reason, 'recognition_unavailable', `${name}：视为适配器故障`);
    const d = (await detail(h, 'u-me', f, doc.doc.id)).body;
    assert.equal(d.recognitionStatus, 'failed', `${name}：资料识别状态`);
    assert.deepEqual(d.observations.map(o => o.name), [], `${name}：观察值一行未写`);
    assert.deepEqual(await textsOf(h, doc.doc.id), texts, `${name}：此前的正文不动`);
    sameSet(await hit(h, 'u-me', f, { q: keep }), [doc.doc.id], `${name}：此前的正文照常可搜`);
    for (const leak of leaks) assert.deepEqual(await hit(h, 'u-me', f, { q: leak }), [], `${name}：不合规的正文「${leak}」不可搜`);
  }
  // 各条都走到之后，对照组仍然可搜：没有任何一次失败波及别的资料
  sameSet(await hit(h, 'u-me', f, { q: '对照的正文' }), [fine.doc.id]);
  // 边界：恰好 20000 码点可以写入
  const edge = await seedDoc(h, port, 'u-me', f, { tag: 'PT3-EDGE', patientId: p, title: '边界长度' });
  port.plan(edge.file.sha256, input => ({ fields: {}, observations: [], pages: [{ sourceFileId: own(input), page: 1, text: '字'.repeat(19994) + '结尾的目标词' }] }));
  const t = await rerecognize(h, 'u-me', f, edge.doc.id);
  assert.equal(t.status, 'complete');
  sameSet(await hit(h, 'u-me', f, { q: '结尾的目标词' }), [edge.doc.id]);
});

// ---------- 规则 (d)：正文只以搜索片段出现 ----------
test('正文只以搜索片段出现：资料详情与列表都不原样返回识别正文；片段从命中词前最多 60 个码点起、总长不超过 200 个码点', async () => {
  const fam = await seedFamily(h, { members: ['v-me'], patients: [{ displayName: '甲' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const long = '甲'.repeat(100) + '目标词' + '乙'.repeat(300);
  const doc = await seedDoc(h, port, 'v-me', f, { tag: 'PT4', patientId: p, pages: 3, title: '片段测试', texts: [long, '开头就是目标词 再接一长串', '很短 目标词'] });
  for (const res of [await detail(h, 'v-me', f, doc.doc.id), await search(h, 'v-me', f, { patientId: p })]) {
    for (const chunk of [long.slice(0, 150), long.slice(150, 300), '开头就是目标词 再接一长串', '很短 目标词']) {
      assert.equal(res.text.includes(chunk), false, `${res.ctx}：不原样返回识别正文`);
    }
    assert.equal(res.text.includes('pageTexts'), false, `${res.ctx}：没有正文字段`);
  }
  const m = byIdOf(await search(h, 'v-me', f, { q: '目标词' }), doc.doc.id).match;
  assert.deepEqual(m, { field: 'page_text', snippet: '甲'.repeat(60) + '目标词' + '乙'.repeat(137), start: 60, sourceFileId: doc.sourceFileId, page: 1 }, '多页命中取页序最前的一页；片段 200 个码点');
  assert.equal([...m.snippet].length, 200);
  // 命中词在开头：从第 1 个码点起
  assert.deepEqual((await search(h, 'v-me', f, { q: '开头就是' })).body.items[0].match, textMatch('开头就是目标词 再接一长串', '开头就是', doc.sourceFileId, 2));
  assert.equal((await search(h, 'v-me', f, { q: '开头就是' })).body.items[0].match.start, 0);
  // 短文本：片段就是全文
  assert.deepEqual((await search(h, 'v-me', f, { q: '很短' })).body.items[0].match, textMatch('很短 目标词', '很短', doc.sourceFileId, 3));
  // 命中词靠近末尾：片段到文末为止
  const tail = '丙'.repeat(120) + '末尾的目标词';
  const doc2 = await seedDoc(h, port, 'v-me', f, { tag: 'PT4-TAIL', patientId: p, title: '片段末尾', texts: [tail] });
  const t = (await search(h, 'v-me', f, { q: '末尾的' })).body.items.find(d => d.id === doc2.doc.id).match;
  assert.deepEqual(t, textMatch(tail, '末尾的', doc2.sourceFileId, 1));
  assert.equal([...t.snippet].length, 66, '命中词前最多 60 个码点');
});
const byIdOf = (res, id) => res.body.items.find(d => d.id === id);

// ---------- 规则 (b)：随资料清除而清除；回收站期间保留但不参与搜索 ----------
test('删除、恢复与清除：回收站期间正文保留但不参与搜索，恢复后继续可用；清除后正文随之清除', async () => {
  const fam = await seedFamily(h, { members: ['w-me'], patients: [{ displayName: '甲' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const doc = await seedDoc(h, port, 'w-me', f, { tag: 'PT5', patientId: p, title: '保留测试', texts: ['正文里的保留词'] });
  const before = (await search(h, 'w-me', f, { q: '保留词' })).body.items[0].match;
  const del = await remove(h, 'w-me', f, doc.doc.id, await versionOf(h, 'w-me', f, doc.doc.id));
  ok(del, 200);
  assert.deepEqual(await hit(h, 'w-me', f, { q: '保留词' }), [], '删除后不参与搜索');
  assert.equal((await pageTexts(h, doc.doc.id)).length, 1, '回收站期间正文保留');
  ok(await restore(h, 'w-me', f, doc.doc.id, del.body.version), 200);
  assert.deepEqual((await search(h, 'w-me', f, { q: '保留词' })).body.items[0].match, before, '恢复后同一片段重新可搜');
  ok(await remove(h, 'w-me', f, doc.doc.id, await versionOf(h, 'w-me', f, doc.doc.id)), 200);
  await h.pool.query(`update documents set purge_at = now() - interval '1 second' where id = $1`, [doc.doc.id]);
  await purgeDueDocuments(h.pool, h.storage);
  assert.deepEqual(await pageTexts(h, doc.doc.id), [], '清除级联清除正文');
  assert.deepEqual(await hit(h, 'w-me', f, { q: '保留词' }), []);
  ok(await detail(h, 'w-me', f, doc.doc.id), 404, '夹具：资料已清除');
});

// ---------- 规则 (a)：写回门槛与候选完全相同 ----------
test('写回门槛与候选相同：任务发起后资料版本前进（人工改了标题）仍照写正文；资料在档是唯一条件', async () => {
  const fam = await seedFamily(h, { members: ['x-me'], patients: [{ displayName: '甲' }] });
  const { familyId: f, patientIds: [p] } = fam;
  const file = uniquePdf('PT6');
  let release;
  const gate = new Promise(r => {
    release = r;
  });
  port.plan(file.sha256, async input => {
    await gate; // 放行前不返回：任务停在执行中
    return { fields: {}, observations: [], pages: [{ sourceFileId: input.sources[0].sourceFileId, page: 1, text: '晚到任务的正文' }] };
  });
  const doc = await uploadDoc(h, { as: 'x-me', familyId: f, file, patientId: p });
  const req = await recognize(h, 'x-me', f, doc.id);
  ok(req, 201);
  const seen = port.inputs.length;
  while (port.inputs.length === seen) await sleep(5);
  ok(await patch(h, 'x-me', f, doc.id, { expectedVersion: doc.version, title: '任务期间改的标题' }), 200, '任务执行期间人工写入：版本前进');
  release();
  const t = await waitTask(h, req.body.id);
  assert.equal(t.status, 'complete', '版本前进不阻断写回');
  sameSet(await hit(h, 'x-me', f, { q: '晚到任务的正文' }), [doc.id], '照写正文');
  sameSet(await hit(h, 'x-me', f, { q: '任务期间改的标题' }), [doc.id]);
});
