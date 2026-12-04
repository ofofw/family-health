// SLC-002 集成测试（TASK-004 操作 11–17）：AC-102、AC-103、AC-105、AC-109、AC-110、AC-111、AC-112、AC-115、AC-116、AC-121，逐条对应 specs/acceptance.json。
// 身份与数据库状态由夹具构造；识别端口与内容指纹可用替身注入（DEC-012）；这是服务端集成层证据，不是真实登录、真机或真实 OCR 质量验收。
// PDF 夹具由代码生成；替身按 sha256 固定输出，测试按输出特征挑选字节（findPdf），断言的是状态迁移而非识别质量。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../../services/api/dist/http/app.js';
import { standInResult, contentSignature } from '../../services/api/dist/recognition/standin.js';
import { RecognitionError } from '../../services/api/dist/recognition/port.js';
import { purgeDueDocuments } from '../../services/api/dist/maintenance/purge.js';
import {
  startHarness, fixtureAuth, CURSOR_SECRET, key, sha256, seedFamily, revoke,
  uploadSessionsPath, uploadContentPath, documentsPath, documentPath, restorationPath,
} from './harness.mjs';

// ---------- 夬具 ----------

/** 最小合法 PDF：N 个页对象（每页一段文字），页数由 /Type /Page 对象计数得出。 */
function pdf(pages, salt = '') {
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(' ');
  let objs = `1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[${kids}]/Count ${pages}>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n`;
  for (let i = 0; i < pages; i++) objs += `${4 + i} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents ${4 + pages + i} 0 R/Resources<</Font<</F1 3 0 R>>>>>>endobj\n`;
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 12 Tf 10 100 Td (${salt}Page) Tj ET`;
    objs += `${4 + pages + i} 0 obj<</Length ${text.length}>>stream\n${text}\nendstream endobj\n`;
  }
  const bytes = Buffer.from(`%PDF-1.4\n${objs}trailer<</Root 1 0 R/Size ${4 + 2 * pages}>>\n%%EOF\n`);
  return { bytes, mediaType: 'application/pdf', size: bytes.length, sha256: sha256(bytes), pages };
}
function uniquePdf(tag) {
  const base = pdf(1);
  const marker = Buffer.from(`%${tag}\n`);
  const bytes = Buffer.concat([base.bytes.subarray(0, 9), marker, base.bytes.subarray(9)]);
  return { bytes, mediaType: 'application/pdf', size: bytes.length, sha256: sha256(bytes) };
}
/** 按替身输出特征挑一份单页 PDF（max 次内找不到即失败：夹具问题，不是产品问题）。 */
function findPdf(pred, tag, patients = [], max = 20000) {
  for (let i = 0; i < max; i++) {
    const f = uniquePdf(`${tag}-${i}`);
    const r = standInResult(f.sha256, 1, patients);
    if (pred(r)) return { f, r };
  }
  assert.fail(`夹具：${max} 次内未找到满足条件的 PDF（${tag}）`);
}

const ok = (res, status) => assert.equal(res.status, status, res.ctx + ' ' + res.text);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
async function until(pred, what, timeout = 8000) {
  const end = Date.now() + timeout;
  while (!(await pred())) {
    if (Date.now() > end) assert.fail(`超时：${what}`);
    await sleep(10);
  }
}

// ---------- 请求助手（路径见 specs/contracts/openapi.json） ----------

const recognitionRequestsPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/recognition-requests`;
const confirmationsPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/observations/confirmations`;
const observationsPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/observations`;
const suggestionsPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/duplicate-suggestions`;
const duplicatesPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/duplicates`;
const duplicatePath = (familyId, documentId, duplicateDocumentId) => `${duplicatesPath(familyId, documentId)}/${duplicateDocumentId}`;
const dismissalsPath = (familyId, observationId) => `/families/${familyId}/observations/${observationId}/dismissals`;

async function newSession(h, { as, familyId, bytes, mediaType, fileName = '化验单.pdf', key: k = key(), ...preset }) {
  return h.api('POST', uploadSessionsPath(familyId), {
    as, headers: { 'idempotency-key': k },
    body: { fileName, mediaType, size: bytes.length, sha256: sha256(bytes), ...preset },
  });
}
async function quickUpload(h, opts) {
  const created = await newSession(h, opts);
  ok(created, 201);
  const up = await h.api('PUT', uploadContentPath(opts.familyId, created.body.id), { as: opts.as, bytes: opts.bytes, contentType: opts.mediaType });
  ok(up, 200);
  return up.body;
}
/** 上传一份资料（可带预设），返回资料摘要。 */
async function mkDoc(h, as, familyId, f, preset = {}) {
  return (await quickUpload(h, { as, familyId, bytes: f.bytes, mediaType: f.mediaType, ...preset })).document;
}
const req = (h, as, familyId, documentId, k = key(), extra = {}) => h.api('POST', recognitionRequestsPath(familyId, documentId), { as, headers: { 'idempotency-key': k }, ...extra });
const detail = (h, as, familyId, id) => h.api('GET', documentPath(familyId, id), { as });
const patch = (h, as, familyId, id, body, k = key()) => h.api('PATCH', documentPath(familyId, id), { as, headers: { 'idempotency-key': k }, body });
const confirm = (h, as, familyId, id, items, k = key()) => h.api('POST', confirmationsPath(familyId, id), { as, headers: { 'idempotency-key': k }, body: { items } });
const dismiss = (h, as, familyId, observationId, expectedVersion, k = key()) => h.api('POST', dismissalsPath(familyId, observationId), { as, headers: { 'idempotency-key': k }, body: { expectedVersion } });
const create = (h, as, familyId, id, body, k = key()) => h.api('POST', observationsPath(familyId, id), { as, headers: { 'idempotency-key': k }, body });
const suggestions = (h, as, familyId, id) => h.api('GET', suggestionsPath(familyId, id), { as });
const link = (h, as, familyId, id, duplicateDocumentId, expectedVersion, expectedDuplicateVersion, k = key()) =>
  h.api('POST', duplicatesPath(familyId, id), { as, headers: { 'idempotency-key': k }, body: { duplicateDocumentId, expectedVersion, expectedDuplicateVersion } });
const unlink = (h, as, familyId, id, duplicateDocumentId, expectedVersion) =>
  h.api('DELETE', duplicatePath(familyId, id, duplicateDocumentId) + (expectedVersion === undefined ? '' : `?expectedVersion=${encodeURIComponent(expectedVersion)}`), { as });
const listDocs = (h, as, familyId, q = '') => h.api('GET', documentsPath(familyId) + (q ? `?${q}` : ''), { as });
const idsIn = res => res.body.items.map(d => d.id);

async function docRow(h, id) {
  return (await h.pool.query('select * from documents where id = $1', [id])).rows[0];
}
async function taskRow(h, taskId) {
  return (await h.pool.query('select * from recognition_tasks where id = $1', [taskId])).rows[0];
}
async function obsRows(h, documentId) {
  return (await h.pool.query('select * from observations where document_id = $1 order by created_at, id', [documentId])).rows;
}
/** 等任务进入终态，返回任务行。 */
async function waitTask(h, taskId, statuses = ['complete', 'partial', 'failed']) {
  await until(async () => statuses.includes((await taskRow(h, taskId)).status), `任务 ${taskId} 终态`);
  return taskRow(h, taskId);
}
/** 发起识别并等到完成（缺省替身），返回任务行。 */
async function recognize(h, as, familyId, documentId) {
  const t = await req(h, as, familyId, documentId);
  ok(t, 201);
  return waitTask(h, t.body.id);
}

const FIELD = (value, confidence = 0.9) => ({ value, confidence, page: 1 });
const OBS = (name, value, extra = {}) => ({ name, value, unit: null, referenceRange: null, flag: null, observedOn: null, page: 1, confidence: 0.8, ...extra });
const stripTask = d => ({ ...d, recognition: undefined });
const stripVersion = d => { const { version, updatedAt, ...rest } = d; return rest; };

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h?.stop();
});

// ---------- AC-102 / AC-109 ----------

test('AC-102 部分确认：只确认成员后原件可在该成员下找到；未确认数值保持 pending，不属于已确认范围', async () => {
  const { familyId, patientIds } = await seedFamily(h, { members: ['ac102-me'], patients: [{ displayName: '甲' }, { displayName: '乙' }] });
  const { f, r } = findPdf(x => x.observations.length >= 1, 'AC102', [{ id: randomUUID() }]);
  const doc = await mkDoc(h, 'ac102-me', familyId, f);
  ok(await patch(h, 'ac102-me', familyId, doc.id, { expectedVersion: 1, patient: { action: 'set', value: patientIds[0] } }), 200);
  assert.ok(idsIn(await listDocs(h, 'ac102-me', familyId, `patientId=${patientIds[0]}`)).includes(doc.id), '已确认成员：列表可找到');
  assert.ok(!idsIn(await listDocs(h, 'ac102-me', familyId, `patientId=${patientIds[1]}`)).includes(doc.id), '其他成员下不出现');
  assert.ok(!idsIn(await listDocs(h, 'ac102-me', familyId, 'unassigned=true')).includes(doc.id), '不再属于待归属');
  const task = await recognize(h, 'ac102-me', familyId, doc.id);
  assert.equal(task.status, 'complete');
  const d = (await detail(h, 'ac102-me', familyId, doc.id)).body;
  assert.equal(d.patientId, patientIds[0]);
  assert.equal(d.observations.length, r.observations.length);
  assert.ok(d.observations.every(o => o.status === 'pending'), '未确认数值保持 pending');
  assert.equal(d.needsReview, true);
  assert.ok(idsIn(await listDocs(h, 'ac102-me', familyId, 'needsReview=true')).includes(doc.id), '有未确认候选 → 在核对队列');
});

test('AC-109 人工值优先：set/accept 字段、批量确认（含人工更正）、补录；记确认人与时间；资料 version 只因人工写入前进', async () => {
  const { familyId, patientIds } = await seedFamily(h, { members: ['ac109-me'], patients: [{ displayName: '甲' }] });
  const me = h.account('ac109-me');
  const { f, r } = findPdf(x => x.observations.length >= 2 && x.fields.date && x.fields.institution, 'AC109', [{ id: randomUUID() }]);
  const doc = await mkDoc(h, 'ac109-me', familyId, f);
  const t = await req(h, 'ac109-me', familyId, doc.id);
  ok(t, 201);
  assert.equal(t.headers['idempotency-replayed'], 'false');
  assert.equal(t.body.status, 'queued');
  assert.equal(t.body.documentId, doc.id);
  assert.equal(t.body.documentVersion, 1);
  assert.equal(t.body.requestedBy, me);
  assert.ok(t.body.requestedAt);
  assert.equal(t.body.startedAt, null);
  assert.equal(t.body.completedAt, null);
  assert.equal(t.body.failureReason, null);
  const task = await waitTask(h, t.body.id);
  assert.equal(task.status, 'complete');
  let d = (await detail(h, 'ac109-me', familyId, doc.id)).body;
  assert.equal(d.version, 1, '识别写入不改变资料 version');
  assert.equal(d.recognitionStatus, 'complete');
  assert.equal(d.recognition.task.id, t.body.id);
  assert.equal(d.recognition.task.status, 'complete');
  assert.ok(d.recognition.task.startedAt);
  assert.ok(d.recognition.task.completedAt);
  assert.equal(d.recognition.task.documentVersion, 1);
  assert.equal(d.recognition.task.requestedBy, me);
  // 候选 = 替身对同一字节的固定输出（确定性）；观察值 pending、带置信度、未确认
  assert.deepEqual(d.fields.documentType.candidate, { value: r.fields.type.value, confidence: r.fields.type.confidence, page: r.fields.type.page });
  assert.deepEqual(d.fields.date.candidate, { value: r.fields.date.value, confidence: r.fields.date.confidence, page: r.fields.date.page });
  assert.equal(d.observations.length, r.observations.length);
  assert.equal(new Set(d.observations.map(o => o.name)).size, r.observations.length, '夹具：替身观察值名称互不相同');
  for (const o of d.observations) {
    const e = r.observations.find(x => x.name === o.name);
    assert.ok(e, `观察值 ${o.name} 来自替身输出`);
    assert.deepEqual([o.value, o.unit, o.referenceRange, o.flag, o.observedOn, o.page], [e.value, e.unit, e.referenceRange, e.flag, e.observedOn, e.page]);
    assert.equal(o.status, 'pending');
    assert.ok(o.confidence > 0 && o.confidence <= 1);
    assert.equal(o.confirmedBy, null);
    assert.equal(o.confirmedAt, null);
    assert.equal(o.version, 1);
    assert.equal(o.documentId, doc.id);
    assert.equal(o.familyId, familyId);
  }
  assert.equal(d.needsReview, true);
  // set/accept：字段记确认人与时间，候选清空
  const p = await patch(h, 'ac109-me', familyId, doc.id, { expectedVersion: 1, patient: { action: 'set', value: patientIds[0] }, date: { action: 'accept' }, institution: { action: 'accept' } });
  ok(p, 200);
  d = p.body;
  assert.equal(d.version, 2);
  assert.equal(d.patientId, patientIds[0]);
  for (const k of ['patient', 'date', 'institution']) {
    assert.equal(d.fields[k].status, 'confirmed', k);
    assert.equal(d.fields[k].confirmedBy, me, k);
    assert.ok(d.fields[k].confirmedAt, k);
    assert.equal(d.fields[k].candidate, null, k);
  }
  assert.deepEqual(d.fields.date.value, r.fields.date.value);
  assert.equal(d.fields.institution.value, r.fields.institution.value);
  // 批量确认 + 对第二项人工更正（值、标记）：确认人/时间/版本；置信度原样
  const items = d.observations.map((o, i) => ({ observationId: o.id, expectedVersion: o.version, ...(i === 1 ? { value: '6.3', flag: 'normal' } : {}) }));
  const c = await confirm(h, 'ac109-me', familyId, doc.id, items);
  ok(c, 200);
  assert.equal(c.headers['idempotency-replayed'], undefined, '200 响应不带 Idempotency-Replayed');
  assert.equal(c.body.items.length, items.length);
  for (const [i, o] of c.body.items.entries()) {
    assert.equal(o.id, d.observations[i].id);
    assert.equal(o.status, 'confirmed');
    assert.equal(o.version, 2);
    assert.equal(o.confirmedBy, me);
    assert.ok(o.confirmedAt);
    assert.equal(o.confidence, d.observations[i].confidence);
  }
  assert.equal(c.body.items[0].value, r.observations.find(x => x.name === c.body.items[0].name).value, '未更正项保持候选值');
  assert.equal(c.body.items[1].value, '6.3', '人工更正以人工为准');
  assert.equal(c.body.items[1].flag, 'normal');
  d = (await detail(h, 'ac109-me', familyId, doc.id)).body;
  assert.equal(d.version, 2, '确认观察值不改变资料 version');
  assert.ok(d.observations.every(o => o.status === 'confirmed'));
  assert.equal(d.observations[1].value, '6.3');
  // 补录：创建即 confirmed（确认人=当前账号、置信度 null、version 1）；page 缺省 1
  const m = await create(h, 'ac109-me', familyId, doc.id, { name: '体温', value: '36.8', unit: '℃', referenceRange: null, flag: 'normal', observedOn: { precision: 'day', value: '2026-11-20' }, page: 1 });
  ok(m, 201);
  assert.equal(m.headers['idempotency-replayed'], 'false');
  assert.equal(m.body.status, 'confirmed');
  assert.equal(m.body.confirmedBy, me);
  assert.ok(m.body.confirmedAt);
  assert.equal(m.body.confidence, null);
  assert.equal(m.body.version, 1);
  assert.deepEqual(m.body.observedOn, { precision: 'day', value: '2026-11-20' });
  const m2 = await create(h, 'ac109-me', familyId, doc.id, { name: '脉搏', value: '72' });
  ok(m2, 201);
  assert.equal(m2.body.page, 1);
  assert.equal(m2.body.unit, null);
  assert.equal(m2.body.observedOn, null);
  d = (await detail(h, 'ac109-me', familyId, doc.id)).body;
  assert.equal(d.version, 2, '补录不改变资料 version');
  assert.equal(d.observations.length, r.observations.length + 2);
  assert.equal(d.needsReview, true, '仍有未处理候选（documentType）');
  const p2 = await patch(h, 'ac109-me', familyId, doc.id, { expectedVersion: 2, documentType: { action: 'accept' } });
  ok(p2, 200);
  assert.equal(p2.body.version, 3);
  assert.equal(p2.body.needsReview, false, '无 pending 观察、无未处理候选 → 离开核对队列');
  assert.ok(!idsIn(await listDocs(h, 'ac109-me', familyId, 'needsReview=true')).includes(doc.id));
});

// ---------- AC-110 ----------

test('AC-110 后台不覆盖人工值：重跑识别后 confirmed/dismissed 一字不变、pending 候选被替换、dismissed 不出现在任何结果集、资料 version 不变', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac110-me'], patients: [{ displayName: '甲' }] });
  const { f, r } = findPdf(x => x.observations.length === 3 && x.fields.date && x.fields.institution, 'AC110', [{ id: randomUUID() }]);
  const doc = await mkDoc(h, 'ac110-me', familyId, f);
  assert.equal((await recognize(h, 'ac110-me', familyId, doc.id)).status, 'complete');
  let d = (await detail(h, 'ac110-me', familyId, doc.id)).body;
  // 人工：accept 日期、dismiss 机构、documentType 留 pending；观察值 #1 确认、#2 驳回、#3 留 pending；再补录一条
  d = (await patch(h, 'ac110-me', familyId, doc.id, { expectedVersion: 1, date: { action: 'accept' }, institution: { action: 'dismiss' } })).body;
  assert.equal(d.version, 2);
  assert.equal(d.fields.date.status, 'confirmed');
  assert.equal(d.fields.institution.status, 'dismissed');
  const confirmedOld = d.observations[0];
  const dismissedOld = d.observations[1];
  const pendingOld = d.observations[2];
  ok(await confirm(h, 'ac110-me', familyId, doc.id, [{ observationId: confirmedOld.id, expectedVersion: 1 }]), 200);
  const confirmedNow = (await detail(h, 'ac110-me', familyId, doc.id)).body.observations.find(o => o.id === confirmedOld.id);
  assert.equal(confirmedNow.status, 'confirmed');
  const dis = await dismiss(h, 'ac110-me', familyId, dismissedOld.id, 1);
  ok(dis, 200);
  assert.equal(dis.body.status, 'dismissed');
  assert.equal(dis.body.version, 2);
  const manual = (await create(h, 'ac110-me', familyId, doc.id, { name: '脉搏', value: '72' })).body;
  const before = (await detail(h, 'ac110-me', familyId, doc.id)).body;
  assert.equal(before.version, 2);
  assert.equal(before.needsReview, true);
  // 重跑（同版本）
  const task = await recognize(h, 'ac110-me', familyId, doc.id);
  assert.equal(task.status, 'complete');
  assert.equal(task.document_version, 2);
  const after = (await detail(h, 'ac110-me', familyId, doc.id)).body;
  assert.equal(after.version, 2, '识别写入不改资料 version');
  assert.equal(after.recognitionStatus, 'complete');
  assert.equal(after.recognition.task.id, task.id);
  assert.deepEqual(after.fields.date, before.fields.date, 'confirmed 字段一字不变');
  assert.deepEqual(after.fields.institution, before.fields.institution, 'dismissed 字段不被重新填入');
  assert.deepEqual(after.fields.documentType.candidate, { value: r.fields.type.value, confidence: r.fields.type.confidence, page: r.fields.type.page }, '仍 pending 的字段得到新候选');
  assert.deepEqual(after.observations.find(o => o.id === confirmedOld.id), confirmedNow, 'confirmed 观察值一字不变');
  assert.ok(!after.observations.some(o => o.id === dismissedOld.id), 'dismissed 不出现在结果集');
  assert.ok(!after.observations.some(o => o.id === pendingOld.id), '旧 pending 观察值被替换');
  assert.deepEqual(after.observations.find(o => o.id === manual.id), manual, '人工补录不受影响');
  const newPending = after.observations.filter(o => o.status === 'pending');
  assert.deepEqual(newPending.map(o => [o.name, o.value, o.page, o.confidence]).sort(), r.observations.map(o => [o.name, o.value, o.page, o.confidence]).sort(), '新 pending 来自本次任务');
  assert.ok(newPending.every(o => o.version === 1 && o.confirmedBy === null));
  assert.equal(after.needsReview, true);
  const rows = await obsRows(h, doc.id);
  assert.ok(rows.some(o => o.id === dismissedOld.id && o.status === 'dismissed' && o.version === 2), 'dismissed 行原样保留');
  assert.ok(!rows.some(o => o.id === pendingOld.id), '旧 pending 行已删除');
  assert.equal(rows.filter(o => o.status === 'pending').length, r.observations.length);
});

// ---------- 识别任务（替身端口：可控完成） ----------

/** 闸门式端口：每次调用按顺序等待 gates[i]；记录输入以供断言。 */
function gatedPort() {
  const calls = [];
  const gates = [];
  let auto = null;
  const recognition = {
    async recognize(input) {
      const i = calls.length;
      calls.push(input);
      if (auto) return auto;
      gates[i] ??= deferred();
      return gates[i].promise;
    },
  };
  const gp = {
    recognition, calls,
    resolve: (i, result) => gates[i].resolve(result),
    reject: (i, e) => gates[i].reject(e),
    /** 之后的调用立即以 result 完成，并把挂起的闸门全部放开（收尾用）。 */
    auto: result => {
      auto = result;
      for (const g of gates) g.resolve(result);
    },
  };
  return gp;
}

test('requestRecognition：同版本进行中 → 409 STATE_CONFLICT；版本前进后可再发起且同资料串行；同键重放原 201；空体与带 Content-Type 的空体都受理；输出校验与失败映射', async () => {
  const gp = gatedPort();
  const h2 = await startHarness({ recognition: gp.recognition });
  try {
    const { familyId, patientIds } = await seedFamily(h2, { members: ['a'] , patients: [{ displayName: '甲' }] });
    const f = uniquePdf('T4-SERIAL');
    const doc = await mkDoc(h2, 'a', familyId, f);
    const k1 = key();
    const t1 = await req(h2, 'a', familyId, doc.id, k1);
    ok(t1, 201);
    await until(() => gp.calls.length === 1, '任务开始处理');
    // 端口输入：原件句柄（sha256 + 可读字节）、家庭患者
    const input = gp.calls[0];
    assert.equal(input.sources.length, 1);
    assert.equal(input.sources[0].sha256, f.sha256);
    assert.deepEqual(Buffer.from(await input.sources[0].open()), f.bytes, '端口经存储端口读到原件字节');
    assert.deepEqual(input.patients.map(p => p.id), patientIds);
    // 进行中：同版本再发起 → 409；同键重放 → 原 201
    const dup = await req(h2, 'a', familyId, doc.id);
    ok(dup, 409);
    assert.equal(dup.body.code, 'STATE_CONFLICT');
    const replay = await req(h2, 'a', familyId, doc.id, k1);
    ok(replay, 201);
    assert.equal(replay.headers['idempotency-replayed'], 'true');
    assert.deepEqual(replay.body, t1.body);
    let d = (await detail(h2, 'a', familyId, doc.id)).body;
    assert.equal(d.recognitionStatus, 'processing');
    assert.equal(d.recognition.task.status, 'processing');
    assert.ok(d.recognition.task.startedAt);
    // 版本前进（人工修改）后可再发起；新任务等旧任务完成（同资料串行）
    ok(await patch(h2, 'a', familyId, doc.id, { expectedVersion: 1, title: '人工改' }), 200);
    const t2 = await req(h2, 'a', familyId, doc.id);
    ok(t2, 201);
    assert.equal(t2.body.documentVersion, 2);
    await sleep(100);
    assert.equal(gp.calls.length, 1, '旧任务未完成前新任务不开始');
    gp.resolve(0, { fields: { institution: FIELD('旧任务机构') }, observations: [OBS('旧指标', '1')] });
    await waitTask(h2, t1.body.id);
    await until(() => gp.calls.length === 2, '新任务开始');
    d = (await detail(h2, 'a', familyId, doc.id)).body;
    assert.equal(d.fields.institution.candidate.value, '旧任务机构', '旧任务结果按 v1 发起时写入仍 pending 的字段');
    gp.resolve(1, { fields: { institution: FIELD('新任务机构') }, observations: [OBS('新指标', '2')] });
    const row2 = await waitTask(h2, t2.body.id);
    assert.equal(row2.status, 'complete');
    d = (await detail(h2, 'a', familyId, doc.id)).body;
    assert.equal(d.version, 2);
    assert.equal(d.fields.institution.candidate.value, '新任务机构', '后发起的任务最后完成，候选以其为准');
    assert.deepEqual(d.observations.map(o => [o.name, o.value, o.status]), [['新指标', '2', 'pending']]);
    assert.equal(d.recognition.task.id, t2.body.id);
    // 空体：无 Content-Type 与带 Content-Type 的空体都受理；非法 JSON → 400
    gp.auto({ fields: {}, observations: [] });
    const kEmpty = key();
    const empty = await h2.api('POST', recognitionRequestsPath(familyId, doc.id), { as: 'a', headers: { 'idempotency-key': kEmpty }, raw: '' });
    ok(empty, 201);
    assert.equal((await waitTask(h2, empty.body.id)).status, 'complete');
    const bad = await h2.api('POST', recognitionRequestsPath(familyId, doc.id), { as: 'a', headers: { 'idempotency-key': key() }, raw: '{"x":' });
    ok(bad, 400);
    assert.ok(!bad.body.message.includes('"x"'), '语法错误不回显请求体');
    // 同键异 payload → 409 IDEMPOTENCY_CONFLICT
    // 空对象 `{}` 与无请求体是同一 payload：同键重放返回原 201，不新建任务；同键指向另一份资料 → 409 IDEMPOTENCY_CONFLICT
    const asObj = await h2.api('POST', recognitionRequestsPath(familyId, doc.id), { as: 'a', headers: { 'idempotency-key': kEmpty }, body: {} });
    ok(asObj, 201);
    assert.equal(asObj.headers['idempotency-replayed'], 'true');
    assert.deepEqual(asObj.body, empty.body);
    assert.equal((await h2.pool.query('select count(*)::int as n from recognition_tasks where document_id = $1', [doc.id])).rows[0].n, 3);
    const other = await mkDoc(h2, 'a', familyId, uniquePdf('T4-SERIAL-2'));
    const xc = await req(h2, 'a', familyId, other.id, kEmpty);
    ok(xc, 409);
    assert.equal(xc.body.code, 'IDEMPOTENCY_CONFLICT');
    // 任务完成后：同版本可再次发起（非冲突）
    const again = await req(h2, 'a', familyId, doc.id);
    ok(again, 201);
    await waitTask(h2, again.body.id);
    assert.equal((await docRow(h2, doc.id)).recognition_status, 'complete');
    assert.deepEqual((await detail(h2, 'a', familyId, doc.id)).body.observations, [], '空结果：旧 pending 观察值被清空');
  } finally {
    await h2.stop();
  }
});

// ---------- AC-103 / AC-121（旧任务与人工写入的交错） ----------

test('AC-103 版本冲突：旧版本保存 → 409 VERSION_CONFLICT 带 conflict 且不写入；旧识别任务随后完成只补仍 pending 的字段，不覆盖人工值', async () => {
  const gp = gatedPort();
  const h2 = await startHarness({ recognition: gp.recognition });
  try {
    const { familyId, patientIds } = await seedFamily(h2, { members: ['a', 'b'], patients: [{ displayName: '甲' }, { displayName: '乙' }] });
    const f = uniquePdf('AC103');
    const doc = await mkDoc(h2, 'a', familyId, f);
    const t = await req(h2, 'a', familyId, doc.id);
    ok(t, 201);
    await until(() => gp.calls.length === 1, '任务开始处理');
    // 两账号都读到 v1；a 先保存；b 以旧版本保存 → 明确冲突
    assert.equal((await detail(h2, 'a', familyId, doc.id)).body.version, 1);
    assert.equal((await detail(h2, 'b', familyId, doc.id)).body.version, 1);
    ok(await patch(h2, 'a', familyId, doc.id, { expectedVersion: 1, patient: { action: 'set', value: patientIds[0] }, title: 'A 改' }), 200);
    const stale = await patch(h2, 'b', familyId, doc.id, { expectedVersion: 1, title: 'B 改' });
    ok(stale, 409);
    assert.equal(stale.body.code, 'VERSION_CONFLICT');
    assert.deepEqual(stale.body.conflict, { resource: 'document', id: doc.id, expectedVersion: 1, currentVersion: 2 });
    assert.equal(stale.headers['retry-after'], undefined);
    assert.equal((await docRow(h2, doc.id)).title, 'A 改');
    // b 刷新后携带新版本再保存 → 成功，记 b 的操作
    const fresh = await patch(h2, 'b', familyId, doc.id, { expectedVersion: 2, title: 'B 改' });
    ok(fresh, 200);
    assert.equal(fresh.body.version, 3);
    // 旧任务（v1 发起）此时完成：给一个与人工归属不同的 patient 候选 + 机构候选 + 观察值
    gp.resolve(0, { fields: { patient: FIELD(patientIds[1]), institution: FIELD('旧任务机构') }, observations: [OBS('旧指标', '1')] });
    assert.equal((await waitTask(h2, t.body.id)).status, 'complete');
    const d = (await detail(h2, 'b', familyId, doc.id)).body;
    assert.equal(d.title, 'B 改');
    assert.equal(d.version, 3, '识别写入不推进版本');
    assert.equal(d.patientId, patientIds[0], '人工归属不被旧任务覆盖');
    assert.equal(d.fields.patient.status, 'confirmed');
    assert.equal(d.fields.patient.candidate, null);
    assert.equal(d.fields.institution.candidate.value, '旧任务机构', '仍 pending 的字段补候选');
    assert.deepEqual(d.observations.map(o => [o.name, o.status]), [['旧指标', 'pending']]);
    assert.equal(d.recognition.task.documentVersion, 1);
    assert.equal(d.needsReview, true);
    // 冲突后旧版本同样不能确认观察值/重复关联（见 AC-112）
  } finally {
    gp.auto({ fields: {}, observations: [] });
    await h2.stop();
  }
});

test('AC-121 删除后旧任务不复活：资料删除后完成的任务丢弃结果（failed/document_deleted）；恢复后不出现晚到候选，识别状态如实为失败', async () => {
  const gp = gatedPort();
  const h2 = await startHarness({ recognition: gp.recognition });
  try {
    const { familyId } = await seedFamily(h2, { members: ['a'] });
    const f = uniquePdf('AC121');
    const doc = await mkDoc(h2, 'a', familyId, f);
    const t = await req(h2, 'a', familyId, doc.id);
    ok(t, 201);
    await until(() => gp.calls.length === 1, '任务开始处理');
    const del = await h2.api('DELETE', documentPath(familyId, doc.id), { as: 'a', query: { expectedVersion: '1' } });
    ok(del, 200);
    // 回收站中的资料对识别/读取都不可见
    ok(await req(h2, 'a', familyId, doc.id), 404);
    gp.resolve(0, { fields: { institution: FIELD('晚到机构') }, observations: [OBS('晚到指标', '9')] });
    const row = await waitTask(h2, t.body.id);
    assert.equal(row.status, 'failed');
    assert.equal(row.failure_reason, 'document_deleted');
    assert.ok(row.completed_at);
    const dr = await docRow(h2, doc.id);
    assert.equal(dr.status, 'deleted');
    assert.equal(dr.recognition_status, 'failed');
    assert.equal(dr.version, 2, '任务丢弃不改 version');
    assert.equal(dr.institution_candidate, null);
    assert.deepEqual(await obsRows(h2, doc.id), []);
    // 恢复（version+1）：不出现晚到候选；任务与失败原因如实可见
    ok(await h2.api('POST', restorationPath(familyId, doc.id), { as: 'a', headers: { 'idempotency-key': key() }, body: { expectedVersion: 2 } }), 200);
    const d = (await detail(h2, 'a', familyId, doc.id)).body;
    assert.equal(d.version, 3);
    assert.equal(d.status, 'active');
    assert.equal(d.recognitionStatus, 'failed');
    assert.equal(d.recognition.task.id, t.body.id);
    assert.equal(d.recognition.task.failureReason, 'document_deleted');
    assert.equal(d.fields.institution.candidate, null);
    assert.deepEqual(d.observations, []);
    assert.equal(d.needsReview, true, '归属仍未确认');
    // 恢复后可重新发起并完成
    gp.auto({ fields: { institution: FIELD('恢复后机构') }, observations: [] });
    const t2 = await req(h2, 'a', familyId, doc.id);
    ok(t2, 201);
    assert.equal(t2.body.documentVersion, 3);
    assert.equal((await waitTask(h2, t2.body.id)).status, 'complete');
    const d2 = (await detail(h2, 'a', familyId, doc.id)).body;
    assert.equal(d2.recognitionStatus, 'complete');
    assert.equal(d2.fields.institution.candidate.value, '恢复后机构');
    assert.equal(d2.version, 3);
  } finally {
    await h2.stop();
  }
});

test('识别失败映射：端口抛 source_unreadable / 任意异常 / 输出不合规 → 任务 failed、资料状态同步、不写一行候选；partial → 任务与资料记 partial', async () => {
  const modes = {
    unreadable: async () => { throw new RecognitionError('source_unreadable'); },
    boom: async () => { throw new Error('供应商挂了'); },
    bad: async () => ({ fields: { institution: FIELD('x'.repeat(121)) }, observations: [OBS('指标', '1', { confidence: 2 })] }),
    partial: async () => ({ fields: { institution: FIELD('只认出机构') }, observations: [], partial: true }),
    // 真实适配器会读原件字节：经输入句柄 open() 读取
    read: async input => { await Promise.all(input.sources.map(s => s.open())); return { fields: {}, observations: [] }; },
  };
  let mode = 'unreadable';
  const h2 = await startHarness({ recognition: { recognize: input => modes[mode](input) } });
  try {
    const { familyId } = await seedFamily(h2, { members: ['a'] });
    const expect = {
      unreadable: ['failed', 'source_unreadable'],
      boom: ['failed', 'recognition_unavailable'],
      bad: ['failed', 'recognition_unavailable'],
      partial: ['partial', null],
    };
    for (const [m, [status, reason]] of Object.entries(expect)) {
      mode = m;
      const doc = await mkDoc(h2, 'a', familyId, uniquePdf(`T4-${m}`));
      const t = await req(h2, 'a', familyId, doc.id);
      ok(t, 201);
      const row = await waitTask(h2, t.body.id);
      assert.equal(row.status, status, m);
      assert.equal(row.failure_reason, reason, m);
      const d = (await detail(h2, 'a', familyId, doc.id)).body;
      assert.equal(d.recognitionStatus, status, m);
      assert.equal(d.recognition.task.failureReason, reason, m);
      assert.equal(d.version, 1, m);
      if (m === 'partial') {
        assert.equal(d.fields.institution.candidate.value, '只认出机构');
        assert.equal(d.needsReview, true);
      } else {
        assert.equal(d.fields.institution.candidate, null, `${m}：不写一行候选`);
        assert.deepEqual(await obsRows(h2, doc.id), [], m);
      }
    }
    // 原件在存储中缺失：执行器经端口读原件失败 → source_unreadable（不是进程崩溃）
    mode = 'read';
    const doc = await mkDoc(h2, 'a', familyId, uniquePdf('T4-missing'));
    await h2.storage.delete((await h2.pool.query('select f.storage_key from source_files f join document_sources ds on ds.source_file_id = f.id where ds.document_id = $1', [doc.id])).rows[0].storage_key);
    const t = await req(h2, 'a', familyId, doc.id);
    ok(t, 201);
    const row = await waitTask(h2, t.body.id);
    assert.equal(row.status, 'failed');
    assert.equal(row.failure_reason, 'source_unreadable');
  } finally {
    await h2.stop();
  }
});

test('进程重启恢复：中断在 processing 的任务在启动时重新入队并完成；多实例互斥由 partial 唯一索引兜底', async () => {
  const { familyId } = await seedFamily(h, { members: ['recover-me'] });
  const { f, r } = findPdf(x => x.observations.length >= 1, 'T4-RECOVER');
  const doc = await mkDoc(h, 'recover-me', familyId, f);
  // 模拟上次进程崩溃：任务停在 processing
  const stuck = await h.pool.query(
    `insert into recognition_tasks (family_id, document_id, document_version, status, requested_by, started_at)
     values ($1, $2, 1, 'processing', $3, now()) returning id`,
    [familyId, doc.id, h.account('recover-me')],
  );
  await h.pool.query(`update documents set recognition_status = 'processing' where id = $1`, [doc.id]);
  const app2 = await buildApp({ pool: h.pool, auth: fixtureAuth(new Map()), cursorSecret: CURSOR_SECRET, storage: h.storage });
  await app2.ready();
  try {
    const row = await waitTask(h, stuck.rows[0].id);
    assert.equal(row.status, 'complete');
    const d = (await detail(h, 'recover-me', familyId, doc.id)).body;
    assert.equal(d.recognitionStatus, 'complete');
    assert.equal(d.recognition.task.id, stuck.rows[0].id);
    assert.equal(d.observations.length, r.observations.length);
    assert.equal(d.version, 1);
  } finally {
    await app2.close();
  }
  // 同版本进行中任务的互斥由索引保证：直接插入第二条活跃任务失败
  await h.pool.query(`update recognition_tasks set status = 'processing' where id = $1`, [stuck.rows[0].id]);
  await assert.rejects(h.pool.query(
    `insert into recognition_tasks (family_id, document_id, document_version, status, requested_by) values ($1, $2, 1, 'queued', $3)`,
    [familyId, doc.id, h.account('recover-me')],
  ), /recognition_tasks_active|unique/);
});

// ---------- AC-111 / AC-112 ----------

test('AC-111 乐观并发：后者刷新后携带新版本（修改、批量确认、重复确认、撤销）两次都成功、version 依次前进、各记操作人', async () => {
  const { familyId, patientIds } = await seedFamily(h, { members: ['m1', 'm2'], patients: [{ displayName: '甲' }] });
  const m1 = h.account('m1');
  const m2 = h.account('m2');
  const { f } = findPdf(x => x.observations.length >= 2, 'AC111', [{ id: randomUUID() }]);
  const a = await mkDoc(h, 'm1', familyId, f);
  const b = await mkDoc(h, 'm1', familyId, uniquePdf('AC111-B'));
  // 修改：m1 改 → m2 刷新后再改
  const e1 = await patch(h, 'm1', familyId, a.id, { expectedVersion: 1, title: 'm1 改' });
  ok(e1, 200);
  assert.equal(e1.body.version, 2);
  const e2 = await patch(h, 'm2', familyId, a.id, { expectedVersion: 2, patient: { action: 'set', value: patientIds[0] } });
  ok(e2, 200);
  assert.equal(e2.body.version, 3);
  assert.equal(e2.body.patientId, patientIds[0]);
  assert.equal((await docRow(h, a.id)).updated_by, m2);
  // 批量确认：m1 确认 #1 → m2 刷新后确认 #1（更正）与 #2
  await recognize(h, 'm1', familyId, a.id);
  const o = (await detail(h, 'm1', familyId, a.id)).body.observations;
  const c1 = await confirm(h, 'm1', familyId, a.id, [{ observationId: o[0].id, expectedVersion: 1 }]);
  ok(c1, 200);
  assert.equal(c1.body.items[0].confirmedBy, m1);
  const c2 = await confirm(h, 'm2', familyId, a.id, [{ observationId: o[0].id, expectedVersion: 2, value: '7.7' }, { observationId: o[1].id, expectedVersion: 1 }]);
  ok(c2, 200);
  assert.equal(c2.body.items[0].version, 3);
  assert.equal(c2.body.items[0].confirmedBy, m2);
  assert.equal(c2.body.items[0].value, '7.7');
  assert.equal(c2.body.items[1].confirmedBy, m2);
  assert.equal((await docRow(h, a.id)).version, 3, '确认观察值不改资料 version');
  // 重复确认：m1 关联 → m2 刷新后撤销 → m2 再刷新后重新关联
  const va = (await detail(h, 'm2', familyId, a.id)).body.version;
  const vb = (await detail(h, 'm2', familyId, b.id)).body.version;
  const l1 = await link(h, 'm1', familyId, a.id, b.id, va, vb);
  ok(l1, 201);
  assert.equal(l1.body.confirmedBy, m1);
  assert.equal(l1.body.primaryVersion, va + 1);
  assert.equal(l1.body.duplicateVersion, vb + 1);
  const va2 = (await detail(h, 'm2', familyId, a.id)).body.version;
  ok(await unlink(h, 'm2', familyId, a.id, b.id, va2), 200);
  const va3 = (await detail(h, 'm2', familyId, a.id)).body.version;
  const vb3 = (await detail(h, 'm2', familyId, b.id)).body.version;
  const l2 = await link(h, 'm2', familyId, a.id, b.id, va3, vb3);
  ok(l2, 201);
  assert.equal(l2.body.confirmedBy, m2);
  assert.equal((await h.pool.query('select confirmed_by from duplicate_links where duplicate_document_id = $1', [b.id])).rows[0].confirmed_by, m2);
  assert.equal((await detail(h, 'm1', familyId, b.id)).body.version, vb3 + 1);
});

test('AC-112 版本冲突不写入：旧版本的修改/批量确认（任一项不符）/驳回/重复确认/撤销 → 409 VERSION_CONFLICT 带 conflict，无任何写入；批量确认整批不写', async () => {
  const { familyId, patientIds } = await seedFamily(h, { members: ['m1', 'm2'], patients: [{ displayName: '甲' }] });
  const { f } = findPdf(x => x.observations.length >= 2, 'AC112', [{ id: randomUUID() }]);
  const a = await mkDoc(h, 'm1', familyId, f);
  const b = await mkDoc(h, 'm1', familyId, uniquePdf('AC112-B'));
  const DOC = id => ({ resource: 'document', id });
  // 修改
  ok(await patch(h, 'm1', familyId, a.id, { expectedVersion: 1, title: 'm1 改' }), 200);
  const stale = await patch(h, 'm2', familyId, a.id, { expectedVersion: 1, title: 'm2 改' });
  ok(stale, 409);
  assert.deepEqual(stale.body.conflict, { ...DOC(a.id), expectedVersion: 1, currentVersion: 2 });
  assert.equal((await docRow(h, a.id)).title, 'm1 改');
  // 批量确认：#1 已被 m1 确认；m2 以旧版本批量确认 #1 + #2 → 整批 409，#2 不写
  await recognize(h, 'm1', familyId, a.id);
  const o = (await detail(h, 'm1', familyId, a.id)).body.observations;
  ok(await confirm(h, 'm1', familyId, a.id, [{ observationId: o[0].id, expectedVersion: 1 }]), 200);
  const cb = await confirm(h, 'm2', familyId, a.id, [{ observationId: o[1].id, expectedVersion: 1 }, { observationId: o[0].id, expectedVersion: 1, value: '9' }]);
  ok(cb, 409);
  assert.equal(cb.body.code, 'VERSION_CONFLICT');
  assert.deepEqual(cb.body.conflict, { resource: 'observation', id: o[0].id, expectedVersion: 1, currentVersion: 2 });
  assert.equal(cb.body.message, '观察值已被他人修改，请刷新后重试。');
  const rows = await obsRows(h, a.id);
  assert.equal(rows.find(x => x.id === o[1].id).status, 'pending', '整批不写：未冲突项保持 pending');
  assert.equal(rows.find(x => x.id === o[0].id).version, 2);
  // 驳回以旧版本 → 409
  const ds = await dismiss(h, 'm2', familyId, o[0].id, 1);
  ok(ds, 409);
  assert.deepEqual(ds.body.conflict, { resource: 'observation', id: o[0].id, expectedVersion: 1, currentVersion: 2 });
  assert.equal((await obsRows(h, a.id)).find(x => x.id === o[0].id).status, 'confirmed');
  // 重复确认：任一侧版本不符 → 409，无关联写入
  const va = (await detail(h, 'm2', familyId, a.id)).body.version;
  ok(await patch(h, 'm1', familyId, b.id, { expectedVersion: 1, title: 'B 改' }), 200);
  const l1 = await link(h, 'm2', familyId, a.id, b.id, va, 1);
  ok(l1, 409);
  assert.deepEqual(l1.body.conflict, { ...DOC(b.id), expectedVersion: 1, currentVersion: 2 });
  const l2 = await link(h, 'm2', familyId, a.id, b.id, 1, 2);
  ok(l2, 409);
  assert.deepEqual(l2.body.conflict, { ...DOC(a.id), expectedVersion: 1, currentVersion: va });
  assert.equal((await h.pool.query('select count(*)::int as n from duplicate_links where duplicate_document_id = $1', [b.id])).rows[0].n, 0);
  assert.equal((await docRow(h, a.id)).version, va);
  // 撤销以旧版本 → 409，关联保留
  ok(await link(h, 'm1', familyId, a.id, b.id, va, 2), 201);
  const us = await unlink(h, 'm2', familyId, a.id, b.id, va);
  ok(us, 409);
  assert.deepEqual(us.body.conflict, { ...DOC(a.id), expectedVersion: va, currentVersion: va + 1 });
  assert.equal((await detail(h, 'm1', familyId, b.id)).body.duplicateOf.documentId, a.id);
  ok(await unlink(h, 'm2', familyId, a.id, b.id, va + 1), 200);
  assert.equal((await detail(h, 'm1', familyId, b.id)).body.duplicateOf, null);
});

// ---------- AC-115 / AC-116 / AC-105 ----------

test('AC-115 重复折叠：字节相同的两份 → identical_sha256；确认后重复资料在列表与核对队列折叠到主资料；撤销后恢复独立且字段状态不变', async () => {
  const { familyId, patientIds } = await seedFamily(h, { members: ['me'], patients: [{ displayName: '甲' }] });
  const { f } = findPdf(x => x.observations.length >= 1, 'AC115', [{ id: randomUUID() }]);
  const preset = { documentDate: { precision: 'day', value: '2026-11-20' }, patientId: patientIds[0] };
  const a = await mkDoc(h, 'me', familyId, f, preset);
  const b = await mkDoc(h, 'me', familyId, f, preset);
  let c;
  let cf;
  for (let i = 0; !c; i++) {
    cf = uniquePdf(`AC115-C-${i}`);
    if (contentSignature([{ sha256: cf.sha256, pageCount: 1 }]) !== contentSignature([{ sha256: f.sha256, pageCount: 1 }])) c = await mkDoc(h, 'me', familyId, cf, preset);
  }
  await recognize(h, 'me', familyId, a.id);
  await recognize(h, 'me', familyId, b.id);
  // 同报告计一次：候选只列另一份；独立报告（不同内容）不列
  const sa = await suggestions(h, 'me', familyId, a.id);
  ok(sa, 200);
  assert.deepEqual(sa.body.items.map(s => [s.documentId, s.reason, s.score]), [[b.id, 'identical_sha256', 1]]);
  assert.equal(sa.body.items[0].title, b.title);
  assert.equal(sa.body.items[0].patientId, patientIds[0]);
  assert.deepEqual(sa.body.items[0].date, preset.documentDate);
  // 确认前：三份都独立在列表；a/b 有待核对候选
  assert.equal((await listDocs(h, 'me', familyId)).body.items.length, 3);
  assert.deepEqual(idsIn(await listDocs(h, 'me', familyId, 'needsReview=true')).sort(), [a.id, b.id].sort());
  const bBefore = (await detail(h, 'me', familyId, b.id)).body;
  const va = (await detail(h, 'me', familyId, a.id)).body.version;
  const vb = bBefore.version;
  const l = await link(h, 'me', familyId, a.id, b.id, va, vb);
  ok(l, 201);
  assert.equal(l.body.primaryDocumentId, a.id);
  assert.equal(l.body.duplicateDocumentId, b.id);
  assert.equal(l.body.confirmedBy, h.account('me'));
  assert.ok(l.body.confirmedAt);
  assert.equal(l.body.primaryVersion, va + 1);
  assert.equal(l.body.duplicateVersion, vb + 1);
  // 折叠：列表与核对队列只剩主资料（主资料 duplicates 带重复资料）；includeDuplicates 才都列出
  const all = await listDocs(h, 'me', familyId);
  assert.deepEqual(idsIn(all).sort(), [a.id, c.id].sort());
  assert.deepEqual(all.body.items.find(d => d.id === a.id).duplicates, [{ documentId: b.id, title: b.title }]);
  assert.deepEqual(all.body.items.find(d => d.id === c.id).duplicates, []);
  assert.deepEqual(idsIn(await listDocs(h, 'me', familyId, 'needsReview=true')), [a.id]);
  assert.deepEqual(idsIn(await listDocs(h, 'me', familyId, 'includeDuplicates=true')).sort(), [a.id, b.id, c.id].sort());
  const da = (await detail(h, 'me', familyId, a.id)).body;
  const db = (await detail(h, 'me', familyId, b.id)).body;
  assert.equal(da.duplicateOf, null);
  assert.deepEqual(db.duplicateOf, { documentId: a.id, title: a.title });
  assert.equal(da.observations.length + db.observations.length, db.observations.length * 2, '两份各自的观察值仍可读，趋势只按主资料计（SLC-006）');
  assert.deepEqual(stripVersion({ ...db, duplicateOf: null, duplicates: [], duplicateLink: null }), stripVersion(bBefore), '折叠不改变重复资料的字段与观察值状态');
  // 已关联的资料不再出现在任何候选中
  const sc = await suggestions(h, 'me', familyId, c.id);
  ok(sc, 200);
  assert.deepEqual(sc.body.items, []);
  ok(await link(h, 'me', familyId, c.id, b.id, 1, vb + 1), 409);
  // 撤销：恢复独立、version 前进、字段状态不变
  const u = await unlink(h, 'me', familyId, a.id, b.id, va + 1);
  ok(u, 200);
  assert.equal(u.body.id, b.id);
  assert.equal(u.body.duplicateOf, null);
  assert.equal(u.body.version, vb + 2);
  assert.deepEqual(idsIn(await listDocs(h, 'me', familyId)).sort(), [a.id, b.id, c.id].sort());
  const da2 = (await detail(h, 'me', familyId, a.id)).body;
  const db2 = (await detail(h, 'me', familyId, b.id)).body;
  assert.equal(da2.version, va + 2);
  assert.equal(da2.duplicates.length, 0);
  assert.equal(db2.duplicateOf, null);
  assert.deepEqual(stripVersion(db2), stripVersion(bBefore));
  assert.equal((await h.pool.query('select count(*)::int as n from duplicate_links where primary_document_id = $1 or duplicate_document_id = $2', [a.id, b.id])).rows[0].n, 0, '关联行已删除');
  ok(await unlink(h, 'me', familyId, a.id, b.id, va + 2), 404);
});

test('INV-007 删除解除重复关联：删除重复资料或主资料后关联行消失、对方恢复独立且 version+1；恢复后不复活关联（IR4T-01）', async () => {
  const { familyId } = await seedFamily(h, { members: ['me'] });
  const linksOf = async (...ids) =>
    (await h.pool.query('select primary_document_id as p, duplicate_document_id as d from duplicate_links')).rows.filter(r => ids.includes(r.p) || ids.includes(r.d));
  // ① 删除重复资料：主资料恢复独立且 version+1；重复资料进回收站（其 version 因删除本身 +1）
  const f = uniquePdf('INV007');
  const a = await mkDoc(h, 'me', familyId, f);
  const b = await mkDoc(h, 'me', familyId, f);
  ok(await link(h, 'me', familyId, a.id, b.id, a.version, b.version), 201);
  assert.equal((await linksOf(a.id, b.id)).length, 1);
  const delDup = await h.api('DELETE', documentPath(familyId, b.id) + `?expectedVersion=${b.version + 1}`, { as: 'me' });
  ok(delDup, 200);
  assert.equal(delDup.body.version, b.version + 2);
  assert.deepEqual(await linksOf(a.id, b.id), [], '关联行已删除');
  const aAfter = (await detail(h, 'me', familyId, a.id)).body;
  assert.equal(aAfter.version, a.version + 2, '主资料因关联解除 version+1');
  assert.equal(aAfter.duplicates.length, 0);
  assert.equal(aAfter.duplicateLink, null);
  assert.deepEqual(idsIn(await listDocs(h, 'me', familyId)), [a.id]);
  ok(await unlink(h, 'me', familyId, a.id, b.id, a.version + 2), 404);
  // 恢复重复资料：恢复为独立资料，关联不复活，两份都重新出现在列表
  ok(await h.api('POST', restorationPath(familyId, b.id), { as: 'me', headers: { 'idempotency-key': key() }, body: { expectedVersion: b.version + 2 } }), 200);
  assert.deepEqual(await linksOf(a.id, b.id), []);
  const bBack = (await detail(h, 'me', familyId, b.id)).body;
  assert.equal(bBack.duplicateOf, null);
  assert.equal(bBack.version, b.version + 3);
  assert.deepEqual(idsIn(await listDocs(h, 'me', familyId)).sort(), [a.id, b.id].sort());
  // 字节相同的两份重新成为彼此的候选（都已不参与关联）
  ok(await suggestions(h, 'me', familyId, a.id), 200);
  assert.deepEqual((await suggestions(h, 'me', familyId, a.id)).body.items.map(s => s.documentId), [b.id]);
  // ② 删除主资料：重复资料恢复独立且 version+1、重新出现在列表；恢复主资料后关联同样不复活
  ok(await link(h, 'me', familyId, a.id, b.id, a.version + 2, b.version + 3), 201);
  const delPrimary = await h.api('DELETE', documentPath(familyId, a.id) + `?expectedVersion=${a.version + 3}`, { as: 'me' });
  ok(delPrimary, 200);
  assert.deepEqual(await linksOf(a.id, b.id), []);
  const bFree = (await detail(h, 'me', familyId, b.id)).body;
  assert.equal(bFree.duplicateOf, null);
  assert.equal(bFree.version, b.version + 5, '关联时 +1、主资料删除解除关联时再 +1');
  assert.deepEqual(idsIn(await listDocs(h, 'me', familyId)), [b.id]);
  ok(await h.api('POST', restorationPath(familyId, a.id), { as: 'me', headers: { 'idempotency-key': key() }, body: { expectedVersion: a.version + 4 } }), 200);
  assert.deepEqual(await linksOf(a.id, b.id), []);
  assert.equal((await detail(h, 'me', familyId, a.id)).body.duplicates.length, 0);
  assert.equal((await detail(h, 'me', familyId, b.id)).body.duplicateOf, null);
});

test('AC-116 未确认不合并：仅有候选时各自独立、不折叠、不合并任何值；已删除或已关联的资料不出现在候选中', async () => {
  const { familyId } = await seedFamily(h, { members: ['me'] });
  const { f } = findPdf(x => x.observations.length >= 1, 'AC116', [{ id: randomUUID() }]);
  const a = await mkDoc(h, 'me', familyId, f);
  const b = await mkDoc(h, 'me', familyId, f);
  const d = await mkDoc(h, 'me', familyId, f);
  const e = await mkDoc(h, 'me', familyId, uniquePdf('AC116-E'));
  const sug = await suggestions(h, 'me', familyId, a.id);
  ok(sug, 200);
  assert.deepEqual(sug.body.items.map(s => s.documentId).sort(), [b.id, d.id].sort());
  assert.deepEqual((await suggestions(h, 'me', familyId, b.id)).body.items.map(s => s.documentId).sort(), [a.id, d.id].sort());
  // 未确认：四份都独立列出，无折叠标记，值不合并（只识别 a：候选只落在 a）
  assert.equal((await listDocs(h, 'me', familyId)).body.items.length, 4);
  await recognize(h, 'me', familyId, a.id);
  const da = (await detail(h, 'me', familyId, a.id)).body;
  const db = (await detail(h, 'me', familyId, b.id)).body;
  assert.equal(da.duplicateOf, null);
  assert.equal(da.duplicates.length, 0);
  assert.equal(db.duplicateOf, null);
  assert.equal(db.duplicates.length, 0);
  assert.ok(da.observations.length >= 1);
  assert.equal(db.observations.length, 0, '候选不合并到另一份');
  assert.equal(db.fields.documentType.candidate, null);
  assert.equal(da.duplicates.length, 0);
  // 已删除：不出现在候选中；已关联：两侧都不出现在候选中
  ok(await h.api('DELETE', documentPath(familyId, d.id), { as: 'me', query: { expectedVersion: '1' } }), 200);
  assert.deepEqual((await suggestions(h, 'me', familyId, a.id)).body.items.map(s => s.documentId), [b.id]);
  const va = (await detail(h, 'me', familyId, a.id)).body.version;
  ok(await link(h, 'me', familyId, a.id, b.id, va, 1), 201);
  assert.deepEqual((await suggestions(h, 'me', familyId, e.id)).body.items, []);
  assert.equal((await listDocs(h, 'me', familyId)).body.items.length, 2, '此时只有 a 与 e 独立列出');
});

test('AC-105 重复报告：同报告照片与截图（similar_content）与同日同值独立报告并存：确认后同报告计一次、独立报告保留；撤销可恢复来源', async () => {
  // 替身指纹几乎不碰撞：注入按 sha256 前 2 位取指纹的检测器，使"照片与截图"可判定为相似
  const h2 = await startHarness({ duplicateDetector: { signature: sources => sources[0].sha256.slice(0, 2) } });
  try {
    const { familyId, patientIds } = await seedFamily(h2, { members: ['me'], patients: [{ displayName: '甲' }] });
    const f1 = uniquePdf('AC105-1');
    let f2;
    for (let i = 0; !f2; i++) {
      const g = uniquePdf(`AC105-2-${i}`);
      if (g.sha256 !== f1.sha256 && g.sha256.slice(0, 2) === f1.sha256.slice(0, 2)) f2 = g;
    }
    const preset = { documentDate: { precision: 'day', value: '2026-11-20' }, patientId: patientIds[0] };
    const photo = await mkDoc(h2, 'me', familyId, f1, preset);
    const shot = await mkDoc(h2, 'me', familyId, f2, preset);
    const indep = await mkDoc(h2, 'me', familyId, uniquePdf('AC105-I'), preset);
    const s = await suggestions(h2, 'me', familyId, photo.id);
    ok(s, 200);
    assert.deepEqual(s.body.items.map(x => [x.documentId, x.reason, x.score]), [[shot.id, 'similar_content', 0.8]]);
    assert.equal((await detail(h2, 'me', familyId, photo.id)).body.duplicateOf, null, '未确认前不合并');
    ok(await link(h2, 'me', familyId, photo.id, shot.id, 1, 1), 201);
    assert.deepEqual(idsIn(await listDocs(h2, 'me', familyId)).sort(), [photo.id, indep.id].sort(), '同报告计一次，独立报告保留');
    const u = await unlink(h2, 'me', familyId, photo.id, shot.id, 2);
    ok(u, 200);
    assert.deepEqual(idsIn(await listDocs(h2, 'me', familyId)).sort(), [photo.id, shot.id, indep.id].sort(), '撤销后恢复两份来源');
  } finally {
    await h2.stop();
  }
});

// ---------- 处理顺序与校验（操作 11–17） ----------

test('操作 11–17 处理顺序：401 先于一切；他家庭/无资格/回收站 → 404；字段与查询校验 422；JSON 语法 400；同键异 payload 409；状态冲突 409', async () => {
  const other = await seedFamily(h, { members: ['po-other'] });
  const { familyId } = await seedFamily(h, { members: ['po-me', 'po-rev'] });
  const { f } = findPdf(x => x.observations.length >= 1, 'PO', [{ id: randomUUID() }]);
  const a = await mkDoc(h, 'po-me', familyId, f);
  const b = await mkDoc(h, 'po-me', familyId, uniquePdf('PO-B'));
  await recognize(h, 'po-me', familyId, a.id);
  const obsId = (await detail(h, 'po-me', familyId, a.id)).body.observations[0].id;
  const uuid = randomUUID();
  const calls = {
    requestRecognition: [as => req(h, as, familyId, a.id)],
    confirmObservations: [as => confirm(h, as, familyId, a.id, [{ observationId: obsId, expectedVersion: 1 }])],
    createObservation: [as => create(h, as, familyId, a.id, { name: 'x', value: '1' })],
    dismissObservation: [as => dismiss(h, as, familyId, obsId, 1)],
    listDuplicateSuggestions: [as => suggestions(h, as, familyId, a.id)],
    confirmDuplicate: [as => link(h, as, familyId, a.id, b.id, 2, 1)],
    removeDuplicate: [as => unlink(h, as, familyId, a.id, b.id, 2)],
  };
  // 未认证 → 401（先于路径与对象校验：随机 id 也是 401）
  for (const [name, [call]] of Object.entries(calls)) {
    const res = await call(undefined);
    ok(res, 401);
    assert.equal(res.body.code, 'UNAUTHENTICATED', name);
    assert.ok(res.headers['www-authenticate'], name);
  }
  ok(await req(h, undefined, uuid, uuid), 401);
  // 他家庭成员 / 资格已撤销 → 404（不泄露存在性）
  await revoke(h, familyId, h.account('po-rev'));
  for (const [name, [call]] of Object.entries(calls)) {
    ok(await call('po-other'), 404, `${name} 他家庭`);
    ok(await call('po-rev'), 404, `${name} 无资格`);
  }
  ok(await suggestions(h, 'po-me', other.familyId, a.id), 404, '资料不属于路径中的家庭');
  ok(await confirm(h, 'po-me', familyId, b.id, [{ observationId: obsId, expectedVersion: 1 }]), 404, '观察值不属于本资料 → 整批 404');
  ok(await confirm(h, 'po-me', familyId, b.id, [{ observationId: obsId, expectedVersion: 1 }, { observationId: randomUUID(), expectedVersion: 1 }]), 404);
  ok(await dismiss(h, 'po-me', familyId, uuid, 1), 404);
  // 422：字段与查询校验
  const v = async (res, field, reason) => {
    ok(res, 422);
    assert.equal(res.body.code, 'VALIDATION_FAILED');
    assert.ok(res.body.violations.some(x => x.field === field && x.reason === reason), `${field}/${reason}: ${res.text}`);
  };
  await v(await req(h, 'po-me', familyId, a.id, 'short'), 'Idempotency-Key', 'out_of_range');
  await v(await h.api('POST', recognitionRequestsPath(familyId, a.id), { as: 'po-me', headers: { 'idempotency-key': key() }, raw: '[1]' }), 'body', 'invalid');
  await v(await h.api('POST', recognitionRequestsPath(familyId, a.id), { as: 'po-me', headers: { 'idempotency-key': key() }, body: { extra: 1 } }), 'extra', 'unknown_field');
  await v(await confirm(h, 'po-me', familyId, a.id, []), 'items', 'invalid');
  await v(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId }]), 'expectedVersion', 'required');
  await v(await confirm(h, 'po-me', familyId, a.id, [{ observationId: 'nope', expectedVersion: 1 }]), 'items.0.observationId', 'invalid');
  await v(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 1 }, { observationId: obsId, expectedVersion: 1 }]), 'items.1.observationId', 'invalid');
  await v(await create(h, 'po-me', familyId, a.id, { name: '', value: '1' }), 'name', 'required');
  await v(await create(h, 'po-me', familyId, a.id, { name: 'x', value: '1', observedOn: { precision: 'day', value: '2026-02-30' } }), 'observedOn', 'invalid');
  await v(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 1, observedOn: { precision: 'day', value: '2026-02-30' } }]), 'items.0.observedOn', 'invalid');
  await v(await dismiss(h, 'po-me', familyId, obsId, 0), 'expectedVersion', 'out_of_range');
  await v(await link(h, 'po-me', familyId, a.id, a.id, 1, 1), 'duplicateDocumentId', 'invalid');
  await v(await unlink(h, 'po-me', familyId, a.id, b.id, 'abc'), 'expectedVersion', 'invalid');
  await v(await unlink(h, 'po-me', familyId, a.id, b.id, undefined), 'expectedVersion', 'required');
  // 400：JSON 语法错误（不回显）
  const bad = await h.api('POST', confirmationsPath(familyId, a.id), { as: 'po-me', headers: { 'idempotency-key': key() }, raw: '{"items": [' });
  ok(bad, 400);
  assert.equal(bad.body.code, 'BAD_REQUEST');
  assert.ok(!bad.body.message.includes('items'), '语法错误不回显请求体');
  // 409 IDEMPOTENCY_CONFLICT：同键异 payload（通过校验后才比较）
  const kc = key();
  ok(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 1 }], kc), 200);
  const ic = await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 1, value: '2' }], kc);
  ok(ic, 409);
  assert.equal(ic.body.code, 'IDEMPOTENCY_CONFLICT');
  // 409 STATE_CONFLICT：已驳回再确认/再驳回；已关联再关联
  const kd = key();
  const d1 = await dismiss(h, 'po-me', familyId, obsId, 2, kd);
  ok(d1, 200);
  const d2 = await dismiss(h, 'po-me', familyId, obsId, 2, kd);
  ok(d2, 200);
  assert.deepEqual(d2.body, d1.body, '幂等重放返回原响应');
  const d3 = await dismiss(h, 'po-me', familyId, obsId, 3);
  ok(d3, 409);
  assert.equal(d3.body.code, 'STATE_CONFLICT');
  ok(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 3 }]), 409);
  ok(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 3 }, { observationId: randomUUID(), expectedVersion: 1 }]), 404, '可见性 404 先于状态冲突');
  ok(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 2 }]), 409, '已驳回项以旧版本确认：版本冲突');
  // 已确认的观察值也可驳回（之后不再出现在结果集）
  const o2 = (await detail(h, 'po-me', familyId, a.id)).body.observations[0];
  ok(await dismiss(h, 'po-me', familyId, o2.id, o2.version), 200);
  assert.ok(!(await detail(h, 'po-me', familyId, a.id)).body.observations.some(x => x.id === o2.id));
  const va = (await detail(h, 'po-me', familyId, a.id)).body.version;
  const vb = (await detail(h, 'po-me', familyId, b.id)).body.version;
  ok(await link(h, 'po-me', familyId, a.id, b.id, va, vb), 201);
  ok(await link(h, 'po-me', familyId, a.id, b.id, va + 1, vb + 1), 409);
  ok(await link(h, 'po-me', familyId, b.id, a.id, vb + 1, va + 1), 409);
  ok(await unlink(h, 'po-me', familyId, a.id, b.id, va + 1), 200);
  // 回收站：一切操作 404
  ok(await h.api('DELETE', documentPath(familyId, a.id), { as: 'po-me', query: { expectedVersion: String(va + 2) } }), 200);
  ok(await req(h, 'po-me', familyId, a.id), 404);
  ok(await confirm(h, 'po-me', familyId, a.id, [{ observationId: obsId, expectedVersion: 3 }]), 404);
  ok(await create(h, 'po-me', familyId, a.id, { name: 'x', value: '1' }), 404);
  ok(await dismiss(h, 'po-me', familyId, obsId, 3), 404);
  ok(await suggestions(h, 'po-me', familyId, a.id), 404);
  ok(await link(h, 'po-me', familyId, a.id, b.id, va + 2, vb + 2), 404);
  ok(await unlink(h, 'po-me', familyId, a.id, b.id, va + 2), 404);
});

test('幂等重放不因资料进入回收站而改判：带幂等键的写入在资料已删除时同键回放原响应且无新写入；清除后同键 404（IR4-02）', async () => {
  const { familyId } = await seedFamily(h, { members: ['me'] });
  const { f } = findPdf(x => x.observations.length >= 2, 'IR402'); // 替身输出至少两条观察值：一条确认、一条驳回
  const a = await mkDoc(h, 'me', familyId, f);
  const b = await mkDoc(h, 'me', familyId, f);
  // 五类带幂等键的写入各留一条成功记录：发起识别、确认观察值、驳回观察值、人工补录、关联重复
  const kReq = key();
  const t = await req(h, 'me', familyId, a.id, kReq);
  ok(t, 201);
  await waitTask(h, t.body.id);
  const o = (await detail(h, 'me', familyId, a.id)).body.observations;
  const confirmItems = [{ observationId: o[0].id, expectedVersion: 1 }];
  const kConfirm = key();
  const c = await confirm(h, 'me', familyId, a.id, confirmItems, kConfirm);
  ok(c, 200);
  const kDismiss = key();
  const ds = await dismiss(h, 'me', familyId, o[1].id, 1, kDismiss);
  ok(ds, 200);
  const manual = { name: '脉搏', value: '72' };
  const kCreate = key();
  const m = await create(h, 'me', familyId, a.id, manual, kCreate);
  ok(m, 201);
  const kLink = key();
  const va = (await detail(h, 'me', familyId, a.id)).body.version;
  const vb = b.version;
  const l = await link(h, 'me', familyId, a.id, b.id, va, vb, kLink);
  ok(l, 201);
  // 主资料进入回收站（关联随之解除）后，同键同载荷重放一律回放原响应；新键请求仍按回收站规则 404
  const del = await h.api('DELETE', documentPath(familyId, a.id) + `?expectedVersion=${va + 1}`, { as: 'me' });
  ok(del, 200);
  ok(await req(h, 'me', familyId, a.id), 404);
  const snapshot = async () => (await h.pool.query(`select
    (select count(*)::int from recognition_tasks) as tasks,
    (select count(*)::int from observations) as observations,
    (select count(*)::int from duplicate_links) as links,
    (select count(*)::int from idempotency_keys) as keys,
    (select coalesce(sum(version), 0)::int from documents) as doc_versions,
    (select coalesce(sum(version), 0)::int from observations) as obs_versions`)).rows[0];
  const replayAll = () => [
    ['requestRecognition', req(h, 'me', familyId, a.id, kReq), t],
    ['confirmObservations', confirm(h, 'me', familyId, a.id, confirmItems, kConfirm), c],
    ['dismissObservation', dismiss(h, 'me', familyId, o[1].id, 1, kDismiss), ds],
    ['createObservation', create(h, 'me', familyId, a.id, manual, kCreate), m],
    ['confirmDuplicate', link(h, 'me', familyId, a.id, b.id, va, vb, kLink), l],
  ];
  const before = await snapshot();
  for (const [name, promise, original] of replayAll()) {
    const replay = await promise;
    assert.equal(replay.status, original.status, `${name} 重放状态码: ${replay.ctx}`);
    // 契约只给 201 类响应声明 Idempotency-Replayed；200 类操作（确认、驳回）以"回收站资料上新请求本会 404、旧版本本会 409"佐证确为重放
    assert.equal(replay.headers['idempotency-replayed'], original.headers['idempotency-replayed'] === undefined ? undefined : 'true', name);
    assert.deepEqual(replay.body, original.body, `${name} 重放须回原响应`);
  }
  assert.deepEqual(await snapshot(), before, '重放不产生任何新写入');
  // 清除：键记录随对象一并清除，之后同键请求按资源不存在 404，不重建任何数据
  await h.pool.query(`update documents set purge_at = now() - interval '1 second' where id = $1`, [a.id]);
  assert.equal((await purgeDueDocuments(h.pool, h.storage)).documents, 1);
  for (const [name, promise] of replayAll()) {
    const replay = await promise;
    assert.equal(replay.status, 404, `${name} 清除后同键须 404: ${replay.ctx}`);
    assert.equal(replay.headers['idempotency-replayed'], undefined, name);
  }
  assert.equal(await docRow(h, a.id), undefined, '旧键不重建已清除资料');
  assert.deepEqual(await obsRows(h, a.id), []);
  ok(await detail(h, 'me', familyId, b.id), 200); // 同摘要的另一份资料不受影响
});
