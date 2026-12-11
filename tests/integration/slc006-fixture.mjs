// SLC-006 集成测试共用夹具：可编排的识别端口（逐页正文、观察值都由测试给定）、按规格种一份资料。
// 身份与数据库状态由夹具构造；这是服务端集成层证据，不是真实登录、真机或真实 OCR 质量验收。
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { DeterministicStandIn } from '../../services/api/dist/recognition/standin.js';
import { CURSOR_SECRET, key, sha256, uploadContentPath, uploadSessionsPath, documentsPath, documentPath, restorationPath } from './harness.mjs';

export const ok = (res, status, note = '') => assert.equal(res.status, status, res.ctx + ' ' + res.text + (note ? ` — ${note}` : ''));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 最小合法 PDF：N 个页对象，页数由 /Type /Page 对象计数得出。 */
export function pdf(pages) {
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(' ');
  let objs = `1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[${kids}]/Count ${pages}>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n`;
  for (let i = 0; i < pages; i++) objs += `${4 + i} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents ${4 + pages + i} 0 R/Resources<</Font<</F1 3 0 R>>>>>>endobj\n`;
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 12 Tf 10 100 Td (Page) Tj ET`;
    objs += `${4 + pages + i} 0 obj<</Length ${text.length}>>stream\n${text}\nendstream endobj\n`;
  }
  const bytes = Buffer.from(`%PDF-1.4\n${objs}trailer<</Root 1 0 R/Size ${4 + 2 * pages}>>\n%%EOF\n`);
  return { bytes, mediaType: 'application/pdf', size: bytes.length, sha256: sha256(bytes), pages };
}
/** 内容互不相同的单页 PDF（同一 tag 下按序号区分），避免被当成重复内容。 */
export function uniquePdf(tag, pages = 1) {
  const base = pdf(pages);
  const marker = Buffer.from(`%${tag}\n`);
  const bytes = Buffer.concat([base.bytes.subarray(0, 9), marker, base.bytes.subarray(9)]);
  return { bytes, mediaType: 'application/pdf', size: bytes.length, sha256: sha256(bytes) };
}

/**
 * 可编排的识别端口：按首个原件的 sha256 查表；表项是结果或 (input) => 结果。
 * 没有编排时退回确定性替身（与生产缺省一致），这样「不提供正文」与「替身正文」两种适配器都能测。
 */
export class ScriptedPort {
  constructor() {
    this.plans = new Map();
    this.inputs = [];
    this.fallback = new DeterministicStandIn();
  }
  plan(fileSha256, result) {
    this.plans.set(fileSha256, result);
    return this;
  }
  async recognize(input) {
    this.inputs.push(input);
    const plan = this.plans.get(input.sources[0].sha256);
    if (plan === undefined) return this.fallback.recognize(input);
    return typeof plan === 'function' ? plan(input) : plan;
  }
}

export const OBS = (name, value, extra = {}) => ({ name, value, unit: null, referenceRange: null, flag: null, observedOn: null, page: 1, confidence: 0.8, ...extra });
export const DAY = value => ({ precision: 'day', value });

const recognitionRequestsPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/recognition-requests`;
const duplicatesPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/duplicates`;
const observationsPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/observations`;
const dismissalsPath = (familyId, observationId) => `/families/${familyId}/observations/${observationId}/dismissals`;
const confirmationsPath = (familyId, documentId) => `${documentPath(familyId, documentId)}/observations/confirmations`;
const indicatorPath = (familyId, patientId) => `/families/${familyId}/patients/${patientId}/indicators`;
const resultsPath = (familyId, patientId) => `/families/${familyId}/patients/${patientId}/indicator-results`;
const followsPath = (familyId, patientId) => `/families/${familyId}/patients/${patientId}/follows`;

export async function newSession(h, { as, familyId, bytes, mediaType, fileName = '化验单.pdf', key: k = key(), ...preset }) {
  return h.api('POST', uploadSessionsPath(familyId), { as, headers: { 'idempotency-key': k }, body: { fileName, mediaType, size: bytes.length, sha256: sha256(bytes), ...preset } });
}
export const detail = (h, as, familyId, id) => h.api('GET', documentPath(familyId, id), { as });
export const patch = (h, as, familyId, id, body, k = key()) => h.api('PATCH', documentPath(familyId, id), { as, headers: { 'idempotency-key': k }, body });
export const confirm = (h, as, familyId, id, items, k = key()) => h.api('POST', confirmationsPath(familyId, id), { as, headers: { 'idempotency-key': k }, body: { items } });
export const recognize = (h, as, familyId, id, k = key()) => h.api('POST', recognitionRequestsPath(familyId, id), { as, headers: { 'idempotency-key': k } });
export const remove = (h, as, familyId, id, version) => h.api('DELETE', documentPath(familyId, id), { as, query: { expectedVersion: String(version) } });
export const restore = (h, as, familyId, id, version) => h.api('POST', restorationPath(familyId, id), { as, headers: { 'idempotency-key': key() }, body: { expectedVersion: version } });

/** 搜索：query 是对象，由 URLSearchParams 编码（可表达重复参数与空白）。 */
export const search = (h, as, familyId, query) => h.api('GET', documentsPath(familyId), { as, query });
export const link = (h, as, familyId, id, body) => h.api('POST', duplicatesPath(familyId, id), { as, headers: { 'idempotency-key': key() }, body });
export const dismiss = (h, as, familyId, observationId, expectedVersion) => h.api('POST', dismissalsPath(familyId, observationId), { as, headers: { 'idempotency-key': key() }, body: { expectedVersion } });
export const createObservation = (h, as, familyId, id, body, k = key()) => h.api('POST', observationsPath(familyId, id), { as, headers: { 'idempotency-key': k }, body });
/** 指标与关注：query 是对象（name、unit、pageSize、cursor），由 URLSearchParams 编码。 */
export const indicators = (h, as, familyId, patientId, query = {}) => h.api('GET', indicatorPath(familyId, patientId), { as, query });
export const results = (h, as, familyId, patientId, query) => h.api('GET', resultsPath(familyId, patientId), { as, query });
export const follows = (h, as, familyId, patientId) => h.api('GET', followsPath(familyId, patientId), { as });
export const follow = (h, as, familyId, patientId, body, k = key()) => h.api('POST', followsPath(familyId, patientId), { as, headers: { 'idempotency-key': k }, body });
export const unfollow = (h, as, familyId, patientId, followId) => h.api('DELETE', `${followsPath(familyId, patientId)}/${followId}`, { as });
/** 查某分组的全部结果（name 必给；unit 为 null 表示无单位分组——不传 unit）。 */
export const groupResults = (h, as, familyId, patientId, { name, unit }) =>
  results(h, as, familyId, patientId, unit === null || unit === undefined ? { name } : { name, unit });
export const idsIn = res => res.body.items.map(d => d.id);
export const sameSet = (actual, expected, note = '') => assert.deepEqual([...actual].sort(), [...expected].sort(), note);
export const byId = (res, id) => res.body.items.find(d => d.id === id);
export const hit = async (h, as, familyId, query) => (await search(h, as, familyId, query)).body.items.map(d => d.id);
export const versionOf = async (h, as, familyId, id) => (await detail(h, as, familyId, id)).body.version;
const cp = s => [...s]; // 码点
/** 按规约从原文推算期望片段：命中词前最多 60 个码点起，总长不超过 200 个码点（同一来源多处命中取第一处）。 */
export const window = (text, kw) => {
  const t = cp(text);
  const lower = t.map(c => c.toLowerCase()).join('');
  const at = lower.indexOf(kw.toLowerCase());
  const start = Math.max(0, at - 60);
  return { snippet: t.slice(start, start + 200).join(''), start: at - start };
};
export const textMatch = (text, kw, sourceFileId, page) => ({ field: 'page_text', ...window(text, kw), sourceFileId, page });
export const fieldMatch = (field, value) => ({ field, snippet: value, start: 0, sourceFileId: null, page: null });
/** 分组列表的 [name, unit] 序列（顺序：name 按码点升序，同 name 无单位在前、unit 升序，与数据库 collate "C" 一致）。 */
export const groupList = res => res.body.items.map(g => [g.name, g.unit]);
/** 指标结果里与排序、可画点判定相关的字段。 */
export const pick = r => ({ value: r.value, numericValue: r.numericValue, observedOn: r.observedOn, plottable: r.plottable });
/** 404 的统一结构（不透露对象存在性）。 */
export const notFoundShape = (res, note = '') => {
  ok(res, 404, note);
  assert.equal(res.body.code, 'NOT_FOUND');
  assert.deepEqual(Object.keys(res.body).sort(), ['code', 'message', 'requestId'], '404 同一结构');
};

async function until(pred, what, timeout = 8000) {
  const end = Date.now() + timeout;
  while (!(await pred())) {
    if (Date.now() > end) assert.fail(`超时：${what}`);
    await sleep(10);
  }
}
async function taskRow(h, taskId) {
  return (await h.pool.query('select * from recognition_tasks where id = $1', [taskId])).rows[0];
}
export async function waitTask(h, taskId, statuses = ['complete', 'partial', 'failed']) {
  await until(async () => statuses.includes((await taskRow(h, taskId)).status), `任务 ${taskId} 终态`);
  return taskRow(h, taskId);
}
export async function pageTexts(h, documentId) {
  return (await h.pool.query('select source_file_id, task_id, page, text from document_page_texts where document_id = $1 order by page', [documentId])).rows;
}

/** 只上传、不识别：需要自行编排识别时机时使用。 */
export async function uploadDoc(h, { as, familyId, file, patientId, fileName = '化验单.pdf' }) {
  const created = await newSession(h, { as, familyId, bytes: file.bytes, mediaType: file.mediaType, fileName, ...(patientId ? { patientId } : {}) });
  ok(created, 201);
  const up = await h.api('PUT', uploadContentPath(familyId, created.body.id), { as, bytes: file.bytes, contentType: file.mediaType });
  ok(up, 200);
  return up.body.document;
}

/** 整批确认（契约每批 1–200 条：超出时分批，仍每批整批原子）。 */
export async function confirmAll(h, as, familyId, id, observations) {
  for (let i = 0; i < observations.length; i += 200) {
    ok(await confirm(h, as, familyId, id, observations.slice(i, i + 200).map(o => ({ observationId: o.id, expectedVersion: o.version }))), 200, `确认第 ${i / 200 + 1} 批`);
  }
}

/**
 * 种一份资料：预设归属与日期（记为已确认）、可改标题/机构，再按 observations/texts 编排一次识别并确认全部观察值。
 * texts：逐页正文字符串数组（第 i 项是第 i+1 页）；null 表示这次识别不带 pages。
 */
export async function seedDoc(h, port, as, familyId, spec) {
  const { patientId = null, date = null, type = null, institution = null, title = null, fileName = '化验单.pdf', texts = undefined, observations = [], fields = {}, confirmObs = true, tag = 'S', pages = 1 } = spec;
  const f = uniquePdf(`${tag}-${randomUUID()}`, pages);
  const recognizes = texts !== undefined || observations.length > 0 || Object.keys(fields).length > 0;
  if (recognizes) {
    port.plan(f.sha256, input => ({
      fields,
      observations,
      ...(texts === undefined ? {} : { pages: texts.map((text, i) => ({ sourceFileId: input.sources[0].sourceFileId, page: i + 1, text })) }),
    }));
  }
  const created = await newSession(h, { as, familyId, bytes: f.bytes, mediaType: f.mediaType, fileName, ...(patientId ? { patientId } : {}), ...(date ? { documentDate: date } : {}), ...(type ? { documentType: type } : {}) });
  ok(created, 201);
  const up = await h.api('PUT', uploadContentPath(familyId, created.body.id), { as, bytes: f.bytes, contentType: f.mediaType });
  ok(up, 200);
  const doc = up.body.document;
  if (title !== null || institution !== null) {
    const body = { expectedVersion: doc.version };
    if (title !== null) body.title = title;
    if (institution !== null) body.institution = { action: 'set', value: institution };
    ok(await patch(h, as, familyId, doc.id, body), 200);
  }
  let task = null;
  if (recognizes) {
    const t = await recognize(h, as, familyId, doc.id);
    ok(t, 201);
    task = await waitTask(h, t.body.id);
    assert.equal(task.status, 'complete', `夹具：识别任务应完成（${task.failure_reason ?? ''}）`);
    const d = (await detail(h, as, familyId, doc.id)).body;
    if (confirmObs && d.observations.length) await confirmAll(h, as, familyId, doc.id, d.observations);
  }
  const d = (await detail(h, as, familyId, doc.id)).body;
  if (patientId) assert.equal(d.fields.patient.status, 'confirmed', '夹具：预设归属应已确认');
  return { doc: d, file: f, sourceFileId: d.originals[0].sourceFileId, observations: d.observations, task };
}

export { CURSOR_SECRET };
