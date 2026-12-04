// SLC-002 集成测试：AC-101、AC-107、AC-108、AC-113、AC-114、AC-117、AC-118，逐条对应 specs/acceptance.json。
// 身份与数据库状态由夹具构造；这是服务端集成层证据，不是真实登录或真机验收。
// 图片夹具为公开图标/样式图（非病历照片），以 base64 内嵌并在加载时核对 sha256；PDF 夹具由代码生成。
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { PassThrough } from 'node:stream';
import { readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { purgeDueDocuments, purgeExpiredUploadSessions } from '../../services/api/dist/maintenance/purge.js';
import {
  startHarness, key, sha256, seedFamily, revoke, documentCounts,
  uploadSessionsPath, uploadSessionPath, uploadContentPath, documentsPath, documentPath, originalPath, restorationPath, patientsPath,
} from './harness.mjs';

// ---------- 夹具 ----------
const WEBP_B64 = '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';
const JPEG_B64 = '/9j/4AAQSkZJRgABAgAAZABkAAD/7AARRHVja3kAAQAEAAAAMAAA/+4ADkFkb2JlAGTAAAAAAf/bAIQACQYGBgcGCQcHCQ0IBwgNDwsJCQsPEQ4ODw4OERENDg4ODg0RERQUFhQUERoaHBwaGiYmJiYmKysrKysrKysrKwEJCAgJCgkMCgoMDwwODA8TDg4ODhMVDg4PDg4VGhMRERERExoXGhYWFhoXHR0aGh0dJCQjJCQrKysrKysrKysr/8AAEQgAjACMAwEiAAIRAQMRAf/EAF4AAQEBAAAAAAAAAAAAAAAAAAABBwEBAQAAAAAAAAAAAAAAAAAAAAIQAAEDAwIHAQEAAAAAAAAAAADwAREhYaExkUFRcYGxwdHh8REBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AyGFEjHaBS2fDDs2zkhKmBKktb7km+ZwwCnXPkLVmCTMItj6AXFxRS465/BTnkAJvkLkJe+7AKKoi2AtRS2zuAWsCb5GOlBN8gKfmuGHZ8MFqIth3ALmFoFwbwKWyAlTAp17uKqBvgBD8sM4fTjhvAhkzhaRkBMKBrfs7jGPIpzy7gFrAqnC0C0gB0EWwBDW2cBVQwm+QtPpa3wBO3sVvszCnLAhkzgL5/RLf13cLQd8/AGlu0Cb5HTx9KuAEieGJEdcehS3eRTp2ATdt3CpIm+QtZwAhROXFeb7swp/ahaM3kBE/jSIUBc/AWrgBN8uNFAl+b7sAXFxFn2YLUU5Ns7gFX8C4ib+hN8gFWXwK3bZglxEJm+gKdciLPsFV/TClsgJUwKJ5FVA7tvIFrfZhVfGJDcsCKaYgAqv6YRbE+RWOWBtu7+AL3yRalXLyKqAIIfk+zARbDgFyEsncYwJvlgFRW+GEWntIi2P0BooyFxcNr8Ep3+ANLbMO+QyhvbiqdgC0kVvgUUiLYgBS2QtPbiVI1/sgOmG9uO+Y8DW+7jS2zAOnj6O2BndwuIAUtkdRN8gFoK3wwXMQyZwHVbClsuNLd4E3yAUR6FVDBR+BafQGt93LVMxJTv8ABts4CVLhcfYWsCb5kC9/BHdU8CLYFY5bMAd+eX9MGthhpbA1vu4B7+RKkaW2Yq4AQtVBBFsAJU/AuIXBhN8gGWnstefhiZyWvLAEnbYS1uzSFP6Jvn4Baxx70JKkQojLib5AVTey1jjgkKJGO0AKWyOm7N7cSpgSpAdPH0Tfd/gp1z5C1ZgKqN9J2wFxcUUuAFLZAm+QC0Fb4YUVRFsAOvj4KW2dwtYE3yAWk/wS/PLMKfmuGHZ8MAXF/Ja32Yi5haAKWz4Ydm2cSpgU693Atb7km+Zwwh+WGcPpxw3gAkzCLY+iYUDW/Z3Adc/gpzyFrAqnALkJe+7DoItgAtRS2zuKqGE3yAx0oJvkdvYrfZmALURbDuL5/RLf13cAuDeBS2RpbtAm+QFVA3wR+3fUtFHoBDJnC0jIXH0HWsgMY8inPLuOkd9chp4z20ALQLSA8cI9jYAIa2zjzjBd8gRafS1vgiUho/kAKcsCGTOGWvoOpkAtB3z8Hm8x2Ff5ADp4+lXAlIvcmwH/2Q==';
const PNG_B64 = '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';

const JPEG = Buffer.from(JPEG_B64, 'base64');
const PNG = Buffer.from(PNG_B64, 'base64');
const WEBP = Buffer.from(WEBP_B64, 'base64');
const FIX = {
  jpeg: { bytes: JPEG, mediaType: 'image/jpeg', size: JPEG.length, sha256: '499141b14881b3c0e369666fa11cfc38afb7c05d7ced6e1b25fb0c61b5f386ed', width: 140, height: 140 },
  png: { bytes: PNG, mediaType: 'image/png', size: PNG.length, sha256: 'e37b0f916fbc3c536206e64e1f865a1578374b575d2b7d7dc2968173d407b3b3', width: 32, height: 32 },
  webp: { bytes: WEBP, mediaType: 'image/webp', size: WEBP.length, sha256: '18f561affd8921c5f093e3a2d1496184d892d1d0ef5a82b64c5133dff727cf94', width: 96, height: 96 },
};
for (const [name, f] of Object.entries(FIX)) assert.equal(sha256(f.bytes), f.sha256, `夹具 ${name} 字节损坏`);

/** 最小合法 PDF：N 个页对象（每页一段文字），页数由 /Type /Page 对象计数得出。 */
function pdf(pages) {
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(' ');
  let objs = `1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[${kids}]/Count ${pages}>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n`;
  for (let i = 0; i < pages; i++) objs += `${4 + i} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents ${4 + pages + i} 0 R/Resources<</Font<</F1 3 0 R>>>>>>endobj\n`;
  for (let i = 0; i < pages; i++) objs += `${4 + pages + i} 0 obj<</Length 18>>stream\nBT /F1 12 Tf 10 100 Td (Page) Tj ET\nendstream endobj\n`;
  const bytes = Buffer.from(`%PDF-1.4\n${objs}trailer<</Root 1 0 R/Size ${4 + 2 * pages}>>\n%%EOF\n`);
  return { bytes, mediaType: 'application/pdf', size: bytes.length, sha256: sha256(bytes), pages };
}

let h;
before(async () => {
  h = await startHarness();
});
after(async () => {
  await h?.stop();
});

const ok = (res, status) => assert.equal(res.status, status, res.ctx + ' ' + res.text);
const MIB = 1024 * 1024;
const DAY = 24 * 3600 * 1000;

/** 创建上传会话（声明 = 真实字节数与摘要，除非显式覆盖 size/sha256）。 */
async function newSession(h, { as, familyId, bytes, mediaType, fileName = '化验单.jpg', size, sha, key: k = key(), ...preset }, headers = {}) {
  return h.api('POST', uploadSessionsPath(familyId), {
    as, headers: { 'idempotency-key': k, ...headers },
    body: { fileName, mediaType, size: size ?? bytes.length, sha256: sha ?? sha256(bytes), ...preset },
  });
}
async function uploadBytes(h, { as, familyId, sessionId, bytes, contentType = 'application/octet-stream' }) {
  return h.api('PUT', uploadContentPath(familyId, sessionId), { as, bytes, contentType });
}
/** 声明 + 上传一步到位，返回 completeUpload 200 的 body（session/document/replayed）。 */
async function quickUpload(h, opts) {
  const created = await newSession(h, opts);
  ok(created, 201);
  const up = await uploadBytes(h, { ...opts, sessionId: created.body.id, contentType: opts.mediaType });
  ok(up, 200);
  return up.body;
}
async function objects(h) {
  const out = [];
  for await (const k of h.storage.list()) out.push(k);
  return out.sort();
}
async function docRow(h, id) {
  return (await h.pool.query('select * from documents where id = $1', [id])).rows[0];
}

// ---------- 上传与原件 ----------

test('AC-107 原件可靠保存：声明→上传 200；大小/摘要/页数/尺寸与真实字节一致；原件可逐字节取回；同字节重放不重复落库', async () => {
  const { familyId, patientIds } = await seedFamily(h, { members: ['ac107-me'], patients: [{ displayName: '爸爸' }] });
  for (const f of [FIX.jpeg, FIX.png, FIX.webp]) {
    const before = await documentCounts(h);
    const created = await newSession(h, { as: 'ac107-me', familyId, bytes: f.bytes, mediaType: f.mediaType, fileName: '2026-11-20-血常规.' + f.mediaType.split('/')[1], patientId: patientIds[0], documentDate: { precision: 'day', value: '2026-11-20' }, documentType: 'lab_report' });
    ok(created, 201);
    assert.equal(created.headers['idempotency-replayed'], 'false');
    const s = created.body;
    assert.equal(s.familyId, familyId);
    assert.equal(s.status, 'pending');
    assert.equal(s.failureReason, null);
    assert.equal(s.documentId, null);
    assert.equal(s.version, 1);
    assert.deepEqual(s.declared, { fileName: '2026-11-20-血常规.' + f.mediaType.split('/')[1], mediaType: f.mediaType, size: f.size, sha256: f.sha256 });
    assert.deepEqual(s.preset, { patientId: patientIds[0], documentDate: { precision: 'day', value: '2026-11-20' }, documentType: 'lab_report' });
    // 会话 24 小时有效（夹具时钟：到期时间在 23~25 小时内）
    const ttl = Date.parse(s.expiresAt) - Date.now();
    assert.ok(ttl > 23 * 3600e3 && ttl < 25 * 3600e3, `expiresAt 应为约 24 小时后，实际 ${ttl}ms`);
    const got = await h.api('GET', uploadSessionPath(familyId, s.id), { as: 'ac107-me' });
    ok(got, 200);
    assert.deepEqual(got.body, s);

    const up = await uploadBytes(h, { as: 'ac107-me', familyId, sessionId: s.id, bytes: f.bytes, contentType: f.mediaType });
    ok(up, 200);
    assert.equal(up.headers['upload-replayed'], 'false');
    assert.equal(up.body.replayed, false);
    const doc = up.body.document;
    assert.equal(up.body.session.id, s.id);
    assert.equal(up.body.session.status, 'saved');
    assert.equal(up.body.session.documentId, doc.id);
    assert.equal(up.body.session.failureReason, null);
    assert.equal(doc.familyId, familyId);
    assert.equal(doc.status, 'active');
    assert.equal(doc.recognitionStatus, 'never', '识别状态不影响保存结果');
    assert.equal(doc.needsReview, false, '归属已预设确认');
    assert.equal(doc.patientId, patientIds[0]);
    assert.deepEqual(doc.date, { precision: 'day', value: '2026-11-20' });
    assert.equal(doc.documentType, 'lab_report');
    assert.equal(doc.title, '2026-11-20-血常规', '默认标题 = 文件名去扩展名');
    assert.equal(doc.version, 1);
    assert.equal(doc.deletedAt, null);
    assert.equal(doc.purgeAt, null);
    assert.equal(doc.duplicateOf, null);
    assert.deepEqual(doc.duplicates, []);

    const detail = await h.api('GET', documentPath(familyId, doc.id), { as: 'ac107-me' });
    ok(detail, 200);
    assert.equal(detail.body.originals.length, 1);
    const o = detail.body.originals[0];
    assert.ok(o.sourceFileId);
    assert.deepEqual(
      { sha256: o.sha256, mediaType: o.mediaType, size: o.size, pageCount: o.pageCount, pageFrom: o.pageFrom, pageTo: o.pageTo, fileName: o.fileName },
      { sha256: f.sha256, mediaType: f.mediaType, size: f.size, pageCount: 1, pageFrom: 1, pageTo: 1, fileName: s.declared.fileName },
    );
    const me = h.account('ac107-me');
    assert.deepEqual(detail.body.fields.patient, { status: 'confirmed', value: patientIds[0], candidate: null, confirmedBy: me, confirmedAt: detail.body.fields.patient.confirmedAt });
    assert.ok(detail.body.fields.patient.confirmedAt);
    assert.deepEqual(detail.body.fields.date, { status: 'confirmed', value: { precision: 'day', value: '2026-11-20' }, candidate: null, confirmedBy: me, confirmedAt: detail.body.fields.date.confirmedAt });
    assert.deepEqual(detail.body.fields.documentType, { status: 'confirmed', value: 'lab_report', candidate: null, confirmedBy: me, confirmedAt: detail.body.fields.documentType.confirmedAt });
    assert.deepEqual(detail.body.fields.institution, { status: 'pending', value: null, candidate: null, confirmedBy: null, confirmedAt: null });
    assert.deepEqual(detail.body.observations, []);
    assert.deepEqual(detail.body.recognition, { status: 'never', task: null });
    assert.equal(detail.body.duplicateLink, null);

    const raw = await h.api('GET', originalPath(familyId, doc.id, o.sourceFileId), { as: 'ac107-me' });
    ok(raw, 200);
    assert.equal(raw.headers.etag, `"${f.sha256}"`);
    assert.equal(raw.headers['content-type'], f.mediaType);
    assert.equal(raw.headers['cache-control'], 'private, no-store');
    assert.equal(Number(raw.headers['content-length']), f.size);
    assert.equal(raw.rawBody.length, f.size);
    assert.equal(sha256(raw.rawBody), f.sha256);
    assert.ok(raw.rawBody.equals(f.bytes), '原件逐字节一致');

    // 存储：按 sha256 寻址的唯一对象；数据库：资料与原件元数据各一行
    assert.ok((await objects(h)).includes(f.sha256));
    const after = await documentCounts(h);
    assert.deepEqual(after, { ...before, documents: before.documents + 1, sourceFiles: before.sourceFiles + 1, uploadSessions: before.uploadSessions + 1, idem: before.idem + 1 });
    const sf = (await h.pool.query('select sha256, size_bytes, page_count, width, height, storage_key from source_files where sha256 = $1', [f.sha256])).rows;
    assert.equal(sf.length, 1, '同 sha256 的原件元数据去重共享');
    assert.deepEqual({ ...sf[0], size_bytes: Number(sf[0].size_bytes), page_count: sf[0].page_count }, { sha256: f.sha256, size_bytes: f.size, page_count: 1, width: f.width, height: f.height, storage_key: f.sha256 });
    const ds = (await h.pool.query('select * from document_sources where document_id = $1', [doc.id])).rows;
    assert.equal(ds.length, 1);
    assert.equal(ds[0].source_file_id, o.sourceFileId);
    assert.equal(ds[0].upload_session_id, s.id);

    // 同字节再次 PUT：重放 200（replayed=true），不新增资料/原件/对象
    const again = await uploadBytes(h, { as: 'ac107-me', familyId, sessionId: s.id, bytes: f.bytes, contentType: f.mediaType });
    ok(again, 200);
    assert.equal(again.headers['upload-replayed'], 'true');
    assert.equal(again.body.replayed, true);
    assert.equal(again.body.document.id, doc.id);
    assert.deepEqual(again.body.document, doc);
    assert.equal(again.body.session.status, 'saved');
    assert.deepEqual(await documentCounts(h), after);
    const saved = await h.api('GET', uploadSessionPath(familyId, s.id), { as: 'ac107-me' });
    ok(saved, 200);
    assert.equal(saved.body.status, 'saved');
    assert.equal(saved.body.documentId, doc.id);
  }
  assert.deepEqual(await objects(h), [FIX.jpeg.sha256, FIX.png.sha256, FIX.webp.sha256].sort());
});

test('AC-107 PDF 原件：页数按页对象计数写入；多页 PDF 一次上传整份引用', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac107b-me'] });
  const f = pdf(3);
  const { document: doc } = await quickUpload(h, { as: 'ac107b-me', familyId, bytes: f.bytes, mediaType: f.mediaType, fileName: '体检报告.pdf' });
  assert.equal(doc.title, '体检报告');
  const detail = await h.api('GET', documentPath(familyId, doc.id), { as: 'ac107b-me' });
  ok(detail, 200);
  const o = detail.body.originals[0];
  assert.deepEqual({ pageCount: o.pageCount, pageFrom: o.pageFrom, pageTo: o.pageTo, size: o.size, sha256: o.sha256 }, { pageCount: 3, pageFrom: 1, pageTo: 3, size: f.size, sha256: f.sha256 });
  const raw = await h.api('GET', originalPath(familyId, doc.id, o.sourceFileId), { as: 'ac107b-me' });
  ok(raw, 200);
  assert.equal(raw.headers['content-type'], 'application/pdf');
  assert.ok(raw.rawBody.equals(f.bytes));
  assert.equal(doc.patientId, null, '未预设归属 → 待归档');
  assert.equal(doc.needsReview, true);
});

test('AC-108 字节不符不落库：长度/摘要/类型/不可解码/超限/超页 各自 413/422，会话 failed 带原因，无残留字节与资料；修正后同会话可重试成功', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac108-me'] });
  const f = FIX.jpeg;
  const zeros = Buffer.concat([f.bytes.subarray(0, 2), Buffer.alloc(f.size - 2)]);
  // declared：会话声明（合法）；send：实际发送的字节
  const cases = [
    { name: '长度不符（短于声明）', declared: f, send: f.bytes.subarray(0, f.size - 1), status: 422, reason: 'size_mismatch' },
    { name: '长度不符（长于声明）', declared: f, send: Buffer.concat([f.bytes, Buffer.from('x')]), status: 413, reason: 'size_mismatch' },
    { name: '摘要不符', declared: f, send: Buffer.concat([f.bytes.subarray(0, f.size - 2), Buffer.from([f.bytes[f.size - 2] ^ 1, f.bytes[f.size - 1]])]), status: 422, reason: 'sha256_mismatch' },
    { noValidRetry: true, name: '声明 JPEG 实为 PNG', declared: { ...FIX.png, mediaType: 'image/jpeg' }, send: FIX.png.bytes, status: 422, reason: 'undecodable' },
    { name: '魔数对但无法解码', declared: { bytes: zeros, mediaType: 'image/jpeg' }, send: zeros, noValidRetry: true, status: 422, reason: 'undecodable' },
    { name: '声明 PNG 实为 PDF', declared: { bytes: pdf(1).bytes, mediaType: 'image/png' }, send: pdf(1).bytes, noValidRetry: true, status: 422, reason: 'undecodable' },
    { name: 'PDF 超 200 页', declared: { bytes: pdf(201).bytes, mediaType: 'application/pdf' }, send: pdf(201).bytes, noValidRetry: true, status: 422, reason: 'too_many_pages' },
    { noValidRetry: true, name: '真实字节超过 Content-Length 上限（声明 20 MiB 图片）', declared: { bytes: f.bytes, mediaType: 'image/jpeg', size: 20 * MIB }, send: Buffer.concat([f.bytes, Buffer.alloc(20 * MIB + 1 - f.size)]), status: 413, reason: 'size_mismatch' },
  ];
  for (const c of cases) {
    const d = c.declared;
    const before = await documentCounts(h);
    const objsBefore = await objects(h);
    const tmpBefore = await countTemp(h);
    const listBefore = (await h.api('GET', documentsPath(familyId), { as: 'ac108-me' })).body.items.map(i => i.id);
    const created = await newSession(h, { as: 'ac108-me', familyId, bytes: d.bytes, mediaType: d.mediaType, fileName: 'x.bin', ...(d.size === undefined ? {} : { size: d.size }) });
    ok(created, 201);
    const up = await uploadBytes(h, { as: 'ac108-me', familyId, sessionId: created.body.id, bytes: c.send, contentType: d.mediaType });
    assert.equal(up.status, c.status, `${c.name}: ${up.ctx} ${up.text}`);
    assert.equal(up.body.code, c.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_FAILED', c.name);
    // 范围类问题（长度、页数）报 out_of_range；内容类问题（摘要、类型、可解码性）报 invalid
    const rangeLike = c.status === 413 || c.reason === 'size_mismatch' || c.reason === 'too_many_pages';
    assert.deepEqual(up.body.violations, [{ field: 'content', reason: rangeLike ? 'out_of_range' : 'invalid' }], c.name);
    // 会话 failed + 原因；无资料、无原件元数据、无新对象、无临时文件
    const s = await h.api('GET', uploadSessionPath(familyId, created.body.id), { as: 'ac108-me' });
    ok(s, 200);
    assert.equal(s.body.status, 'failed', c.name);
    assert.equal(s.body.failureReason, c.reason, c.name);
    assert.equal(s.body.documentId, null);
    assert.deepEqual(await documentCounts(h), { ...before, uploadSessions: before.uploadSessions + 1, idem: before.idem + 1 }, `${c.name}：无资料/原件写入`);
    assert.deepEqual(await objects(h), objsBefore, `${c.name}：不得留下对象`);
    assert.equal(await countTemp(h), tmpBefore, `${c.name}：不得留下临时文件`);
    const list = await h.api('GET', documentsPath(familyId), { as: 'ac108-me' });
    ok(list, 200);
    assert.deepEqual(list.body.items.map(i => i.id), listBefore, `${c.name}：列表不得新增资料`);
    if (c.noValidRetry) {
      // 声明本身就是不可接受的字节：重复提交结果一致，会话仍 failed、原因不变，依旧无资料
      const again = await uploadBytes(h, { as: 'ac108-me', familyId, sessionId: created.body.id, bytes: c.send, contentType: d.mediaType });
      assert.equal(again.status, c.status, c.name);
      const s2 = await h.api('GET', uploadSessionPath(familyId, created.body.id), { as: 'ac108-me' });
      assert.equal(s2.body.status, 'failed');
      assert.equal(s2.body.failureReason, c.reason);
      assert.deepEqual(await documentCounts(h), { ...before, uploadSessions: before.uploadSessions + 1, idem: before.idem + 1 }, `${c.name}：重复失败仍无资料`);
      assert.deepEqual(await objects(h), objsBefore, `${c.name}：重复失败仍无对象`);
      continue;
    }
    // 失败后同会话用符合声明的字节重试 → saved，原件逐字节一致
    const retry = await uploadBytes(h, { as: 'ac108-me', familyId, sessionId: created.body.id, bytes: d.bytes, contentType: d.mediaType });
    assert.equal(retry.status, 200, `${c.name} 重试: ${retry.ctx} ${retry.text}`);
    assert.equal(retry.body.replayed, false);
    assert.equal(retry.body.session.status, 'saved');
    assert.equal(retry.body.session.failureReason, null);
    assert.equal(retry.body.document.status, 'active');
    const detail = await h.api('GET', documentPath(familyId, retry.body.document.id), { as: 'ac108-me' });
    ok(detail, 200);
    assert.equal(detail.body.originals.length, 1);
    assert.equal(detail.body.originals[0].sha256, sha256(d.bytes));
    const raw = await h.api('GET', originalPath(familyId, retry.body.document.id, detail.body.originals[0].sourceFileId), { as: 'ac108-me' });
    ok(raw, 200);
    assert.ok(raw.rawBody.equals(d.bytes));
    assert.deepEqual(await objects(h), [...objsBefore, sha256(d.bytes)].filter((v, i, a) => a.indexOf(v) === i).sort(), `${c.name}：重试后只有已保存原件的对象`);
  }
  // 声明本身超过媒体类型上限：创建即 422，不写会话
  const before = await documentCounts(h);
  const tooBig = await newSession(h, { as: 'ac108-me', familyId, bytes: f.bytes, mediaType: 'image/jpeg', size: 20 * MIB + 1 });
  ok(tooBig, 422);
  assert.equal(tooBig.body.code, 'VALIDATION_FAILED');
  assert.deepEqual(await documentCounts(h), before);
});

async function countTemp(h) {
  return (await readdir(h.storageRoot, { recursive: true })).filter(p => typeof p === 'string' && p.includes('tmp')).length;
}

test('AC-108 Content-Type 与声明不符：422 + failed(media_type_mismatch)，字节不落盘；会话 saved 后同字节重放、异字节 409，不再改变会话', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac108b-me'] });
  const p1 = pdf(1);
  // 同长度、不同内容（摘要不同）的另一份合法 PDF：绕过 413 的长度检查，落到 saved 会话的异字节判定
  const p2 = { bytes: Buffer.from(p1.bytes.toString('latin1').replace('(Page)', '(Pagf)'), 'latin1'), mediaType: 'application/pdf' };
  p2.size = p2.bytes.length;
  p2.sha256 = sha256(p2.bytes);
  assert.equal(p2.size, p1.size);
  assert.notEqual(p2.sha256, p1.sha256);
  const created = await newSession(h, { as: 'ac108b-me', familyId, bytes: p1.bytes, mediaType: 'application/pdf', fileName: '体检报告.pdf' });
  ok(created, 201);
  const before = await documentCounts(h);
  const objsBefore = await objects(h);
  for (const contentType of ['image/png', 'application/x-unknown', 'text/plain']) {
    const up = await h.api('PUT', uploadContentPath(familyId, created.body.id), { as: 'ac108b-me', bytes: p1.bytes, contentType });
    ok(up, 422);
    assert.equal(up.body.code, 'VALIDATION_FAILED');
    assert.deepEqual(up.body.violations, [{ field: 'content', reason: 'invalid' }]);
  }
  const s = await h.api('GET', uploadSessionPath(familyId, created.body.id), { as: 'ac108b-me' });
  assert.equal(s.body.status, 'failed');
  assert.equal(s.body.failureReason, 'media_type_mismatch');
  assert.deepEqual(await documentCounts(h), before, '类型不符：无资料/原件写入');
  assert.deepEqual(await objects(h), objsBefore);
  // Content-Type 可带参数；修正后 200
  const good = await uploadBytes(h, { as: 'ac108b-me', familyId, sessionId: created.body.id, bytes: p1.bytes, contentType: 'application/pdf; charset=binary' });
  ok(good, 200);
  assert.equal(good.body.replayed, false);
  const afterSaved = await documentCounts(h);
  // saved 会话：不同字节流 → 409（无 conflict 详情），字节不保留、会话与资料不变
  const other = await uploadBytes(h, { as: 'ac108b-me', familyId, sessionId: created.body.id, bytes: p2.bytes, contentType: 'application/pdf' });
  ok(other, 409);
  assert.equal(other.body.code, 'STATE_CONFLICT');
  assert.equal(other.body.conflict, undefined);
  assert.ok(!other.text.includes(good.body.document.id), '冲突响应不回显资料 ID');
  // saved 会话再次收到错误 Content-Type：不可能是同字节流重放 → 409，不改变会话状态（409 文案：已用不同字节完成）
  const wrongType = await uploadBytes(h, { as: 'ac108b-me', familyId, sessionId: created.body.id, bytes: p1.bytes, contentType: 'image/png' });
  ok(wrongType, 409);
  assert.equal(wrongType.body.code, 'STATE_CONFLICT');
  const still = await h.api('GET', uploadSessionPath(familyId, created.body.id), { as: 'ac108b-me' });
  ok(still, 200);
  assert.equal(still.body.status, 'saved');
  assert.equal(still.body.failureReason, null);
  assert.equal(still.body.documentId, good.body.document.id);
  const doc = await h.api('GET', documentPath(familyId, good.body.document.id), { as: 'ac108b-me' });
  ok(doc, 200);
  assert.equal(doc.body.originals.length, 1);
  assert.equal(doc.body.originals[0].sha256, p1.sha256);
  assert.deepEqual(await documentCounts(h), afterSaved);
  assert.deepEqual(await objects(h), [...objsBefore, p1.sha256].sort(), '只新增已保存原件的对象');
  // 资料已删除、已清除后同字节重放：均按 404 处理（客户端不得据此自动重传）；不带 Upload-Replayed、不新写存储对象、不留临时字节（IR3T-01）
  const tmpBefore = await countTemp(h);
  const del = await h.api('DELETE', documentPath(familyId, good.body.document.id), { as: 'ac108b-me', query: { expectedVersion: good.body.document.version } });
  ok(del, 200);
  const replayDeleted = await uploadBytes(h, { as: 'ac108b-me', familyId, sessionId: created.body.id, bytes: p1.bytes, contentType: 'application/pdf' });
  ok(replayDeleted, 404);
  assert.equal(replayDeleted.headers['upload-replayed'], undefined);
  await h.pool.query(`update documents set purge_at = now() - interval '1 second' where id = $1`, [good.body.document.id]);
  await purgeDueDocuments(h.pool, h.storage);
  assert.equal(await docRow(h, good.body.document.id), undefined, '夹具：资料已清除');
  const replayPurged = await uploadBytes(h, { as: 'ac108b-me', familyId, sessionId: created.body.id, bytes: p1.bytes, contentType: 'application/pdf' });
  ok(replayPurged, 404);
  assert.equal(replayPurged.headers['upload-replayed'], undefined);
  assert.deepEqual(await objects(h), objsBefore, '清除删除了该资料的原件；两次重放 404 都不新写存储对象');
  assert.equal(await countTemp(h), tmpBefore, '重放 404 不保留临时字节');
});

// ---------- 可靠保存 / 归属 / 回收站 ----------

test('AC-101 可靠保存：上传响应丢失后重试只得到一份可读原件；识别未接入不影响保存；校验不通过绝不报已保存', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac101-me'] });
  const f = FIX.jpeg;
  const before = await documentCounts(h);
  const created = await newSession(h, { as: 'ac101-me', familyId, bytes: f.bytes, mediaType: f.mediaType });
  ok(created, 201);
  // 第一次提交：服务端已保存，但客户端"没收到响应"
  const first = await uploadBytes(h, { as: 'ac101-me', familyId, sessionId: created.body.id, bytes: f.bytes, contentType: f.mediaType });
  ok(first, 200);
  assert.equal(first.body.replayed, false);
  assert.equal(first.headers['upload-replayed'], 'false');
  // 客户端重试同一字节流：同一资料、replayed=true，不重复落库、不重复存对象
  const retry = await uploadBytes(h, { as: 'ac101-me', familyId, sessionId: created.body.id, bytes: f.bytes, contentType: f.mediaType });
  ok(retry, 200);
  assert.equal(retry.body.replayed, true);
  assert.equal(retry.headers['upload-replayed'], 'true');
  assert.equal(retry.body.document.id, first.body.document.id);
  assert.equal(retry.body.document.version, first.body.document.version);
  assert.deepEqual(await documentCounts(h), { ...before, documents: before.documents + 1, sourceFiles: before.sourceFiles + 1, uploadSessions: before.uploadSessions + 1, idem: before.idem + 1 });
  assert.ok((await objects(h)).includes(f.sha256));
  // 识别端口未接入（识别服务关闭）：recognitionStatus=never，资料仍 active、原件可读
  const detail = await h.api('GET', documentPath(familyId, first.body.document.id), { as: 'ac101-me' });
  ok(detail, 200);
  assert.equal(detail.body.status, 'active');
  assert.equal(detail.body.recognitionStatus, 'never');
  assert.equal(detail.body.originals.length, 1, '只有一份原件');
  const raw = await h.api('GET', originalPath(familyId, first.body.document.id, detail.body.originals[0].sourceFileId), { as: 'ac101-me' });
  ok(raw, 200);
  assert.equal(raw.headers.etag, `"${f.sha256}"`);
  assert.ok(raw.rawBody.equals(f.bytes));
  const s = await h.api('GET', uploadSessionPath(familyId, created.body.id), { as: 'ac101-me' });
  assert.equal(s.body.status, 'saved');
  assert.equal(s.body.documentId, first.body.document.id);
  // 校验不通过不能报已保存：422 的响应体是 Error，不是 session/document；会话 failed、无资料
  const bad = await newSession(h, { as: 'ac101-me', familyId, bytes: f.bytes, mediaType: f.mediaType });
  ok(bad, 201);
  const rejected = await uploadBytes(h, { as: 'ac101-me', familyId, sessionId: bad.body.id, bytes: f.bytes.subarray(0, f.size - 1), contentType: f.mediaType });
  ok(rejected, 422);
  assert.equal(rejected.body.code, 'VALIDATION_FAILED');
  assert.equal(rejected.body.document, undefined);
  assert.equal(rejected.body.session, undefined);
  assert.equal(rejected.headers['upload-replayed'], undefined);
  const s2 = await h.api('GET', uploadSessionPath(familyId, bad.body.id), { as: 'ac101-me' });
  assert.equal(s2.body.status, 'failed');
  assert.equal(s2.body.documentId, null);
  assert.deepEqual(await documentCounts(h), { ...before, documents: before.documents + 1, sourceFiles: before.sourceFiles + 1, uploadSessions: before.uploadSessions + 2, idem: before.idem + 2 });
  // 新会话提交相同字节：新资料，但存储对象按 sha256 寻址不重复
  const again = await quickUpload(h, { as: 'ac101-me', familyId, bytes: f.bytes, mediaType: f.mediaType });
  assert.notEqual(again.document.id, first.body.document.id);
  assert.deepEqual((await objects(h)).filter(k => k === f.sha256).length, 1);
});

test('AC-113 改归属：clear→待归档、set→成员丙，列表按归属随之变化；改到他家庭患者 404 且不变更；版本不符 409 VERSION_CONFLICT', async () => {
  const { familyId, patientIds: [jia, bing] } = await seedFamily(h, { members: ['ac113-me'], patients: [{ displayName: '甲' }, { displayName: '丙' }] });
  const other = await seedFamily(h, { members: ['ac113-other'], patients: [{ displayName: '别人家的患者' }] });
  const up = await quickUpload(h, { as: 'ac113-me', familyId, bytes: FIX.jpeg.bytes, mediaType: 'image/jpeg', patientId: jia });
  const id = up.document.id;
  const at = async (query) => {
    const r = await h.api('GET', documentsPath(familyId) + query, { as: 'ac113-me' });
    ok(r, 200);
    return r.body.items.map(i => i.id);
  };
  const d0 = await h.api('GET', documentPath(familyId, id), { as: 'ac113-me' });
  assert.equal(d0.body.patientId, jia);
  assert.equal(d0.body.fields.patient.status, 'confirmed');
  const v0 = d0.body.version;
  assert.deepEqual(await at(`?patientId=${jia}`), [id]);
  assert.deepEqual(await at('?unassigned=true'), []);
  // 改为待归档
  const clear = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: v0, patient: { action: 'clear' } } });
  ok(clear, 200);
  assert.equal(clear.body.patientId, null);
  assert.equal(clear.body.fields.patient.status, 'pending');
  assert.equal(clear.body.fields.patient.value, null);
  assert.equal(clear.body.version, v0 + 1);
  assert.deepEqual(await at(`?patientId=${jia}`), [], '甲名下不再包含');
  assert.deepEqual(await at('?unassigned=true'), [id]);
  assert.deepEqual(await at(''), [id], '默认列表仍可见（待归档 ≠ 不可见）');
  // 改归成员丙
  const setBing = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: v0 + 1, patient: { action: 'set', value: bing } } });
  ok(setBing, 200);
  assert.equal(setBing.body.patientId, bing);
  assert.equal(setBing.body.fields.patient.status, 'confirmed');
  assert.deepEqual(await at(`?patientId=${bing}`), [id]);
  assert.deepEqual(await at(`?patientId=${jia}`), []);
  assert.deepEqual(await at('?unassigned=true'), []);
  // 改到他家庭患者：404，与"患者不存在"不可区分，资料不变更
  const toOther = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: v0 + 2, patient: { action: 'set', value: other.patientIds[0] } } });
  ok(toOther, 404);
  const toGhost = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: v0 + 2, patient: { action: 'set', value: randomUUID() } } });
  ok(toGhost, 404);
  assert.deepEqual({ ...toOther.body, requestId: 0 }, { ...toGhost.body, requestId: 0 });
  assert.ok(!toOther.text.includes(other.patientIds[0]));
  const after = await h.api('GET', documentPath(familyId, id), { as: 'ac113-me' });
  assert.equal(after.body.patientId, bing);
  assert.equal(after.body.version, v0 + 2);
  // 版本不符：409 VERSION_CONFLICT，conflict 只含资源、ID 与两个版本号
  const stale = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: v0, patient: { action: 'clear' } } });
  ok(stale, 409);
  assert.equal(stale.body.code, 'VERSION_CONFLICT');
  assert.deepEqual(stale.body.conflict, { resource: 'document', id, expectedVersion: v0, currentVersion: v0 + 2 });
  assert.equal(stale.body.violations, undefined);
  assert.equal((await h.api('GET', documentPath(familyId, id), { as: 'ac113-me' })).body.version, v0 + 2);
  // 字段校验先于版本冲突：422 不消耗版本
  const badAction = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: 99, patient: { action: 'accept' } } });
  ok(badAction, 422);
  assert.deepEqual(badAction.body.violations, [{ field: 'patient', reason: 'invalid' }]);
  // 日期与类型一并修改；clear 后待核对
  const patch = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: v0 + 2, date: { action: 'set', value: { precision: 'day', value: '2026-11-20' } }, documentType: { action: 'set', value: 'lab_report' }, title: '甲的化验单' } });
  ok(patch, 200);
  assert.deepEqual(patch.body.date, { precision: 'day', value: '2026-11-20' });
  assert.equal(patch.body.documentType, 'lab_report');
  assert.equal(patch.body.title, '甲的化验单');
  assert.equal(patch.body.version, v0 + 3);
  assert.deepEqual(await at('?documentType=lab_report'), [id]);
  assert.deepEqual(await at('?documentType=prescription'), []);
  const badDate = await h.api('PATCH', documentPath(familyId, id), { as: 'ac113-me', body: { expectedVersion: v0 + 3, date: { action: 'set', value: { precision: 'day', value: '2026-02-30' } } } });
  ok(badDate, 422);
  assert.deepEqual(badDate.body.violations, [{ field: 'date', reason: 'invalid' }]);
  const row = await docRow(h, id);
  assert.equal(row.updated_by, h.account('ac113-me'), '记录操作人');
});

/** 内容带唯一标记的合法单页 PDF：保证存储对象只被本测试的资料引用（sha256 寻址下同字节会共享对象）。 */
function uniquePdf(tag) {
  const base = pdf(1);
  const marker = Buffer.from(`%${tag}\n`);
  const bytes = Buffer.concat([base.bytes.subarray(0, 9), marker, base.bytes.subarray(9)]);
  return { bytes, mediaType: 'application/pdf', size: bytes.length, sha256: sha256(bytes) };
}

test('AC-114 删除后不可见：读详情/下载/列表统一 404 或不列出；30 天内恢复原样回到在档 version+1；已清除不可恢复 404', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac114-me'] });
  const f = uniquePdf('AC-114');
  const up = await quickUpload(h, { as: 'ac114-me', familyId, bytes: f.bytes, mediaType: f.mediaType });
  const id = up.document.id;
  const srcId = (await h.api('GET', documentPath(familyId, id), { as: 'ac114-me' })).body.originals[0].sourceFileId;
  const v = (await h.api('GET', documentPath(familyId, id), { as: 'ac114-me' })).body.version;
  // 删除：查询参数 expectedVersion 必填；不符 409；成功后 status=deleted、purgeAt=deletedAt+30 天
  const noVersion = await h.api('DELETE', documentPath(familyId, id), { as: 'ac114-me' });
  ok(noVersion, 422);
  assert.deepEqual(noVersion.body.violations, [{ field: 'expectedVersion', reason: 'required' }]);
  const stale = await h.api('DELETE', documentPath(familyId, id) + `?expectedVersion=${v + 5}`, { as: 'ac114-me' });
  ok(stale, 409);
  assert.equal(stale.body.code, 'VERSION_CONFLICT');
  const del = await h.api('DELETE', documentPath(familyId, id) + `?expectedVersion=${v}`, { as: 'ac114-me' });
  ok(del, 200);
  assert.equal(del.body.status, 'deleted');
  assert.equal(del.body.version, v + 1);
  const deletedAt = Date.parse(del.body.deletedAt);
  assert.ok(Math.abs(deletedAt - Date.now()) < 60_000);
  assert.equal(Date.parse(del.body.purgeAt) - deletedAt, 30 * 24 * 3600 * 1000);
  // 不可见：详情、原件、修改、再次删除统一 404；默认列表不列出；回收站列表可见
  const expects404 = [
    await h.api('GET', documentPath(familyId, id), { as: 'ac114-me' }),
    await h.api('GET', originalPath(familyId, id, srcId), { as: 'ac114-me' }),
    await h.api('PATCH', documentPath(familyId, id), { as: 'ac114-me', body: { expectedVersion: v + 1, title: 'x' } }),
    await h.api('DELETE', documentPath(familyId, id) + `?expectedVersion=${v + 1}`, { as: 'ac114-me' }),
  ];
  for (const r of expects404) {
    ok(r, 404);
    assert.equal(r.body.code, 'NOT_FOUND');
    assert.equal(r.body.violations, undefined);
  }
  const ghost = await h.api('GET', documentPath(familyId, randomUUID()), { as: 'ac114-me' });
  assert.deepEqual({ ...expects404[0].body, requestId: 0 }, { ...ghost.body, requestId: 0 }, '回收站资料与不存在不可区分');
  const list = await h.api('GET', documentsPath(familyId), { as: 'ac114-me' });
  assert.deepEqual(list.body.items.map(i => i.id).filter(x => x === id), []);
  const trash = await h.api('GET', documentsPath(familyId) + '?status=deleted', { as: 'ac114-me' });
  assert.deepEqual(trash.body.items.map(i => i.id), [id]);
  assert.equal(trash.body.items[0].status, 'deleted');
  assert.equal(trash.body.items[0].purgeAt, del.body.purgeAt);
  // 原件字节在回收站期间仍在存储中（清除前可恢复）
  assert.ok((await objects(h)).includes(f.sha256));
  // 恢复：幂等键 + expectedVersion；原样回到在档、version+1、deletedAt/purgeAt 清空
  const restoreKey = key();
  const restore = await h.api('POST', restorationPath(familyId, id), { as: 'ac114-me', headers: { 'idempotency-key': restoreKey }, body: { expectedVersion: v + 1 } });
  ok(restore, 200);
  assert.equal(restore.body.status, 'active');
  assert.equal(restore.body.version, v + 2);
  assert.equal(restore.body.deletedAt, null);
  assert.equal(restore.body.purgeAt, null);
  assert.equal(restore.body.title, del.body.title);
  assert.equal(restore.body.patientId, del.body.patientId);
  const detail = await h.api('GET', documentPath(familyId, id), { as: 'ac114-me' });
  ok(detail, 200);
  assert.equal(detail.body.originals[0].sourceFileId, srcId, '原件引用原样');
  const raw = await h.api('GET', originalPath(familyId, id, srcId), { as: 'ac114-me' });
  ok(raw, 200);
  assert.ok(raw.rawBody.equals(f.bytes));
  assert.deepEqual((await h.api('GET', documentsPath(familyId), { as: 'ac114-me' })).body.items.map(i => i.id), [id]);
  assert.deepEqual((await h.api('GET', documentsPath(familyId) + '?status=deleted', { as: 'ac114-me' })).body.items, []);
  // 同键重放：同一响应，不再 bump 版本
  const replay = await h.api('POST', restorationPath(familyId, id), { as: 'ac114-me', headers: { 'idempotency-key': restoreKey }, body: { expectedVersion: v + 1 } });
  ok(replay, 200);
  assert.deepEqual(replay.body, restore.body);
  assert.equal((await h.api('GET', documentPath(familyId, id), { as: 'ac114-me' })).body.version, v + 2);
  // 在档资料不在回收站：恢复 404（即使版本正确）
  const notInTrash = await h.api('POST', restorationPath(familyId, id), { as: 'ac114-me', headers: { 'idempotency-key': key() }, body: { expectedVersion: v + 2 } });
  ok(notInTrash, 404);
  // 再次删除后清除：到期清除（直接调用清除任务）→ 不可恢复 404，原件对象删除，旧幂等键不重建资料
  const del2 = await h.api('DELETE', documentPath(familyId, id) + `?expectedVersion=${v + 2}`, { as: 'ac114-me' });
  ok(del2, 200);
  assert.equal(del2.body.version, v + 3);
  await h.pool.query(`update documents set purge_at = now() - interval '1 second' where id = $1`, [id]);
  const purged = await purgeDueDocuments(h.pool, h.storage);
  assert.deepEqual(purged, { documents: 1, objects: 1 });
  assert.equal(await docRow(h, id), undefined);
  assert.equal((await h.pool.query('select * from source_files where id = $1', [srcId])).rowCount, 0);
  assert.ok(!(await objects(h)).includes(f.sha256), '孤儿对象已删除');
  const afterPurge = [
    await h.api('POST', restorationPath(familyId, id), { as: 'ac114-me', headers: { 'idempotency-key': key() }, body: { expectedVersion: v + 3 } }),
    await h.api('POST', restorationPath(familyId, id), { as: 'ac114-me', headers: { 'idempotency-key': restoreKey }, body: { expectedVersion: v + 1 } }),
    await h.api('GET', documentPath(familyId, id), { as: 'ac114-me' }),
    await h.api('GET', originalPath(familyId, id, srcId), { as: 'ac114-me' }),
  ];
  for (const r of afterPurge) ok(r, 404);
  assert.equal(await docRow(h, id), undefined, '旧键重放不重建已清除资料');
  assert.deepEqual((await h.api('GET', documentsPath(familyId) + '?status=deleted', { as: 'ac114-me' })).body.items, []);
  assert.equal((await h.pool.query('select status from idempotency_keys where key = $1', [restoreKey])).rows[0]?.status, 'tombstone', '资料级幂等键随清除变墓碑');
});

// ---------- 家庭共同可见 / 跨家庭隔离 ----------

test('请求体解析口径：无请求体的操作（deleteDocument）带 Content-Type: application/json 的空体照常受理，不因类型报 400', async () => {
  // app.ts 统一解析器的声明意图（CHG-008 钉住 IR3-07）：空体按"无请求体"处理，与不带 Content-Type 一视同仁
  const { familyId } = await seedFamily(h, { members: ['ct-me'] });
  const f = uniquePdf('CT-DELETE');
  const up = await quickUpload(h, { as: 'ct-me', familyId, bytes: f.bytes, mediaType: f.mediaType });
  const id = up.document.id;
  const v = (await h.api('GET', documentPath(familyId, id), { as: 'ct-me' })).body.version;
  const del = await h.api('DELETE', documentPath(familyId, id) + `?expectedVersion=${v}`, { as: 'ct-me', bytes: Buffer.alloc(0), contentType: 'application/json' });
  ok(del, 200);
  assert.equal(del.body.status, 'deleted');
  assert.equal(del.body.version, v + 1);
  ok(await h.api('GET', documentPath(familyId, id), { as: 'ct-me' }), 404);
});

test('AC-117 家庭共同可见：甲上传的资料，乙可读、改、删、恢复并各记录操作人；同家庭没有只对上传者可见的资料', async () => {
  const { familyId, patientIds: [jia, yi] } = await seedFamily(h, { members: ['ac117-jia', 'ac117-yi'], patients: [{ displayName: '甲' }, { displayName: '乙' }] });
  const f = FIX.webp;
  const a = h.account('ac117-jia');
  const b = h.account('ac117-yi');
  const up = await quickUpload(h, { as: 'ac117-jia', familyId, bytes: f.bytes, mediaType: f.mediaType, patientId: jia });
  const id = up.document.id;
  // 乙读取：详情、原件、列表、会话均可见
  const d = await h.api('GET', documentPath(familyId, id), { as: 'ac117-yi' });
  ok(d, 200);
  assert.equal(d.body.patientId, jia);
  const srcId = d.body.originals[0].sourceFileId;
  const raw = await h.api('GET', originalPath(familyId, id, srcId), { as: 'ac117-yi' });
  ok(raw, 200);
  assert.ok(raw.rawBody.equals(f.bytes));
  assert.equal((await h.api('GET', uploadSessionPath(familyId, up.session.id), { as: 'ac117-yi' })).status, 200);
  const listB = await h.api('GET', documentsPath(familyId), { as: 'ac117-yi' });
  assert.deepEqual(listB.body.items.map(i => i.id), [id]);
  assert.deepEqual((await h.api('GET', documentsPath(familyId), { as: 'ac117-jia' })).body.items.map(i => i.id), [id]);
  let row = await docRow(h, id);
  assert.equal(row.created_by, a, '上传者记录为甲');
  assert.equal(row.patient_confirmed_by, a);
  // 乙修改归属与标题：200，操作人记为乙
  const v1 = d.body.version;
  const patch = await h.api('PATCH', documentPath(familyId, id), { as: 'ac117-yi', body: { expectedVersion: v1, patient: { action: 'set', value: yi }, title: '乙改的标题' } });
  ok(patch, 200);
  assert.equal(patch.body.patientId, yi);
  assert.equal(patch.body.title, '乙改的标题');
  assert.equal(patch.body.version, v1 + 1);
  row = await docRow(h, id);
  assert.equal(row.updated_by, b);
  assert.equal(row.patient_confirmed_by, b);
  // 乙删除：200，删除人记为乙；甲读也 404（家庭内一致）
  const del = await h.api('DELETE', documentPath(familyId, id) + `?expectedVersion=${v1 + 1}`, { as: 'ac117-yi' });
  ok(del, 200);
  assert.equal(del.body.status, 'deleted');
  ok(await h.api('GET', documentPath(familyId, id), { as: 'ac117-jia' }), 404);
  ok(await h.api('GET', originalPath(familyId, id, srcId), { as: 'ac117-jia' }), 404);
  assert.equal((await docRow(h, id)).deleted_by, b);
  // 乙恢复：200，恢复人记为乙；甲再次可见
  const restore = await h.api('POST', restorationPath(familyId, id), { as: 'ac117-yi', headers: { 'idempotency-key': key() }, body: { expectedVersion: v1 + 2 } });
  ok(restore, 200);
  assert.equal(restore.body.status, 'active');
  assert.equal(restore.body.version, v1 + 3);
  row = await docRow(h, id);
  assert.equal(row.restored_by, b);
  assert.equal(row.deleted_at, null);
  const d2 = await h.api('GET', documentPath(familyId, id), { as: 'ac117-jia' });
  ok(d2, 200);
  assert.equal(d2.body.patientId, yi, '恢复后保留乙修改的归属');
  assert.equal(d2.body.title, '乙改的标题');
  // 甲再发起恢复（幂等作用域含账号：乙的键对甲不是重放，这里用新键等价）→ 资料已在档 → 404，且不影响资料
  const crossKey = await h.api('POST', restorationPath(familyId, id), { as: 'ac117-jia', headers: { 'idempotency-key': key() }, body: { expectedVersion: v1 + 3 } });
  ok(crossKey, 404);
  assert.equal((await docRow(h, id)).version, v1 + 3);
});

test('AC-118 跨家庭隔离：家庭乙用甲的会话/资料/原件 ID 访问统一 404 且不可区分；撤销资格后旧会话不能再提交；异账号同键重放不泄密', async () => {
  const A = await seedFamily(h, { members: ['ac118-a', 'ac118-a2'], patients: [{ displayName: '甲家患者' }] });
  const B = await seedFamily(h, { members: ['ac118-b'], patients: [{ displayName: '乙家患者' }] });
  const f = FIX.jpeg;
  const sessionKey = key();
  const created = await newSession(h, { as: 'ac118-a', familyId: A.familyId, bytes: f.bytes, mediaType: f.mediaType, key: sessionKey });
  ok(created, 201);
  const up = await uploadBytes(h, { as: 'ac118-a', familyId: A.familyId, sessionId: created.body.id, bytes: f.bytes, contentType: f.mediaType });
  ok(up, 200);
  const docId = up.body.document.id;
  const srcId = (await h.api('GET', documentPath(A.familyId, docId), { as: 'ac118-a' })).body.originals[0].sourceFileId;
  const pending = await newSession(h, { as: 'ac118-a', familyId: A.familyId, bytes: f.bytes, mediaType: f.mediaType });
  ok(pending, 201);
  // 家庭乙用甲的 ID：统一 404
  const ghost = await h.api('GET', documentPath(B.familyId, randomUUID()), { as: 'ac118-b' });
  ok(ghost, 404);
  const hits = [
    await h.api('GET', uploadSessionPath(B.familyId, created.body.id), { as: 'ac118-b' }),
    await h.api('PUT', uploadContentPath(B.familyId, pending.body.id), { as: 'ac118-b', bytes: f.bytes, contentType: f.mediaType }),
    await h.api('DELETE', uploadSessionPath(B.familyId, pending.body.id), { as: 'ac118-b' }),
    await h.api('GET', documentPath(B.familyId, docId), { as: 'ac118-b' }),
    await h.api('GET', originalPath(B.familyId, docId, srcId), { as: 'ac118-b' }),
    await h.api('PATCH', documentPath(B.familyId, docId), { as: 'ac118-b', body: { expectedVersion: 1, title: '乙改' } }),
    await h.api('DELETE', documentPath(B.familyId, docId) + '?expectedVersion=1', { as: 'ac118-b' }),
    await h.api('POST', restorationPath(B.familyId, docId), { as: 'ac118-b', headers: { 'idempotency-key': key() }, body: { expectedVersion: 1 } }),
    await h.api('GET', documentsPath(B.familyId) + `?patientId=${A.patientIds[0]}`, { as: 'ac118-b' }),
  ];
  for (const r of hits) {
    ok(r, 404);
    assert.deepEqual({ ...r.body, requestId: 0 }, { ...ghost.body, requestId: 0 }, '跨家庭访问与不存在不可区分');
  }
  assert.deepEqual((await h.api('GET', documentsPath(B.familyId), { as: 'ac118-b' })).body.items, []);
  assert.deepEqual((await h.api('GET', documentsPath(B.familyId) + '?status=deleted', { as: 'ac118-b' })).body.items, []);
  // 甲的资源未被乙的尝试改动
  const s = await h.api('GET', uploadSessionPath(A.familyId, pending.body.id), { as: 'ac118-a' });
  assert.equal(s.body.status, 'pending');
  assert.equal(s.body.version, created.body.version);
  const d = await h.api('GET', documentPath(A.familyId, docId), { as: 'ac118-a' });
  assert.equal(d.body.status, 'active');
  assert.equal(d.body.title, '化验单.jpg'.replace('.jpg', ''));
  // 异账号同键重放：乙用甲的 Idempotency-Key 在自己家庭创建会话 → 是乙自己的新会话，不是甲的重放，不泄露甲的资源
  const bCreate = await newSession(h, { as: 'ac118-b', familyId: B.familyId, bytes: f.bytes, mediaType: f.mediaType, key: sessionKey });
  ok(bCreate, 201);
  assert.notEqual(bCreate.body.id, created.body.id);
  assert.equal(bCreate.body.familyId, B.familyId);
  const aReplay = await newSession(h, { as: 'ac118-a', familyId: A.familyId, bytes: f.bytes, mediaType: f.mediaType, key: sessionKey });
  ok(aReplay, 201);
  assert.equal(aReplay.body.id, created.body.id, '甲本人同键仍是重放');
  // 撤销甲2的资格后：旧会话不能再提交、不能读；甲2 的 ID 访问统一 404
  const mine = await newSession(h, { as: 'ac118-a2', familyId: A.familyId, bytes: f.bytes, mediaType: f.mediaType, patientId: A.patientIds[0] });
  ok(mine, 201);
  await revoke(h, A.familyId, h.account('ac118-a2'));
  const revokedHits = [
    await h.api('PUT', uploadContentPath(A.familyId, mine.body.id), { as: 'ac118-a2', bytes: f.bytes, contentType: f.mediaType }),
    await h.api('GET', uploadSessionPath(A.familyId, mine.body.id), { as: 'ac118-a2' }),
    await h.api('GET', documentPath(A.familyId, docId), { as: 'ac118-a2' }),
    await h.api('GET', originalPath(A.familyId, docId, srcId), { as: 'ac118-a2' }),
    await h.api('GET', documentsPath(A.familyId), { as: 'ac118-a2' }),
    await h.api('POST', uploadSessionsPath(A.familyId), { as: 'ac118-a2', headers: { 'idempotency-key': key() }, body: { fileName: 'x.jpg', mediaType: 'image/jpeg', size: f.size, sha256: f.sha256 } }),
  ];
  for (const r of revokedHits) {
    ok(r, 404);
    assert.deepEqual({ ...r.body, requestId: 0 }, { ...ghost.body, requestId: 0 });
  }
  // 旧会话仍由有效成员甲完成：说明撤销只影响被撤销者
  const byA = await uploadBytes(h, { as: 'ac118-a', familyId: A.familyId, sessionId: mine.body.id, bytes: f.bytes, contentType: f.mediaType });
  ok(byA, 200);
  assert.equal(byA.body.document.patientId, A.patientIds[0]);
});

// ---------- 上传会话状态机 / 过期清除 / 存储故障（支撑 AC-101/107/108） ----------

test('上传会话状态机：cancel 后提交 409、saved 后 cancel 409、到期 expired；过期会话清除后同键为新会话；存储不可用 503 且可用同会话重试', async () => {
  const { familyId } = await seedFamily(h, { members: ['ac-sm'] });
  const f = FIX.jpeg;
  const as = 'ac-sm';
  // pending → cancelled：终止，之后提交/再取消都 409
  const c1 = await newSession(h, { as, familyId, bytes: f.bytes, mediaType: f.mediaType });
  const cancel = await h.api('DELETE', uploadSessionPath(familyId, c1.body.id), { as });
  ok(cancel, 200);
  assert.equal(cancel.body.status, 'cancelled');
  assert.equal(cancel.body.failureReason, null);
  assert.equal(cancel.body.version, c1.body.version + 1);
  ok(await uploadBytes(h, { as, familyId, sessionId: c1.body.id, bytes: f.bytes, contentType: f.mediaType }), 409);
  ok(await h.api('DELETE', uploadSessionPath(familyId, c1.body.id), { as }), 409);
  assert.equal((await h.api('GET', uploadSessionPath(familyId, c1.body.id), { as })).body.status, 'cancelled');
  // saved 后 cancel：409
  const c2 = await newSession(h, { as, familyId, bytes: f.bytes, mediaType: f.mediaType });
  ok(await uploadBytes(h, { as, familyId, sessionId: c2.body.id, bytes: f.bytes, contentType: f.mediaType }), 200);
  ok(await h.api('DELETE', uploadSessionPath(familyId, c2.body.id), { as }), 409);
  assert.equal((await h.api('GET', uploadSessionPath(familyId, c2.body.id), { as })).body.status, 'saved');
  // 24 小时到期：读取时按 expired；提交/取消 409
  const c3 = await newSession(h, { as, familyId, bytes: f.bytes, mediaType: f.mediaType });
  await h.pool.query(`update upload_sessions set expires_at = now() - interval '1 second' where id = $1`, [c3.body.id]);
  ok(await uploadBytes(h, { as, familyId, sessionId: c3.body.id, bytes: f.bytes, contentType: f.mediaType }), 409);
  const s3 = await h.api('GET', uploadSessionPath(familyId, c3.body.id), { as });
  assert.equal(s3.body.status, 'expired');
  ok(await h.api('DELETE', uploadSessionPath(familyId, c3.body.id), { as }), 409);
  // 到期 30 天后清除：会话行与其会话级幂等键记录一并清除；同键再来是全新会话（不是重放）
  const k3 = key();
  const c4 = await newSession(h, { as, familyId, bytes: f.bytes, mediaType: f.mediaType, key: k3 });
  await h.pool.query(`update upload_sessions set expires_at = now() - interval '31 days' where id = $1`, [c4.body.id]);
  await h.pool.query(`update upload_sessions set expires_at = now() - interval '31 days' where id = $1`, [c3.body.id]);
  const purgedSessions = await purgeExpiredUploadSessions(h.pool);
  assert.equal(purgedSessions, 2);
  assert.equal((await h.pool.query('select 1 from upload_sessions where id = $1', [c4.body.id])).rowCount, 0);
  assert.equal((await h.pool.query(`select 1 from idempotency_keys where key = $1`, [k3])).rowCount, 0);
  const c5 = await newSession(h, { as, familyId, bytes: f.bytes, mediaType: f.mediaType, key: k3 });
  ok(c5, 201);
  assert.notEqual(c5.body.id, c4.body.id);
  assert.equal(c5.body.status, 'pending');
  // 存储不可用：503 通用文案，不回显底层错误；会话 failed(storage_unavailable)、无资料；存储恢复后同会话重试成功
  const before = await documentCounts(h);
  const realCommit = h.storage.commit.bind(h.storage);
  h.storage.commit = async () => { throw new Error('EACCES /var/fh-store/objects/aa/bb: permission denied'); };
  const failUp = await uploadBytes(h, { as, familyId, sessionId: c5.body.id, bytes: f.bytes, contentType: f.mediaType });
  ok(failUp, 503);
  assert.equal(failUp.body.code, 'SERVICE_UNAVAILABLE');
  assert.equal(failUp.body.message, '服务暂时不可用，请稍后重试。');
  assert.ok(!failUp.text.includes('EACCES') && !failUp.text.includes('fh-store'));
  assert.equal(failUp.headers['cache-control'], 'no-store');
  const s5 = await h.api('GET', uploadSessionPath(familyId, c5.body.id), { as });
  assert.equal(s5.body.status, 'failed');
  assert.equal(s5.body.failureReason, 'storage_unavailable');
  assert.deepEqual(await documentCounts(h), { ...before, uploadSessions: before.uploadSessions });
  h.storage.commit = realCommit;
  const okUp = await uploadBytes(h, { as, familyId, sessionId: c5.body.id, bytes: f.bytes, contentType: f.mediaType });
  ok(okUp, 200);
  assert.equal(okUp.body.session.status, 'saved');
  // 原件读取时存储不可用：503；恢复后 200
  const srcId = okUp.body.document ? (await h.api('GET', documentPath(familyId, okUp.body.document.id), { as })).body.originals[0].sourceFileId : null;
  const realGet = h.storage.get.bind(h.storage);
  h.storage.get = async () => { throw new Error('EIO'); };
  ok(await h.api('GET', originalPath(familyId, okUp.body.document.id, srcId), { as }), 503);
  h.storage.get = realGet;
  ok(await h.api('GET', originalPath(familyId, okUp.body.document.id, srcId), { as }), 200);
});

test('listDocuments 游标：翻页无重复无遗漏；篡改/跨账号/跨家庭/换过滤条件/换页大小的游标一律 422 cursor invalid', async () => {
  const { familyId, patientIds: [familyPatient] } = await seedFamily(h, { members: ['ac-cur-a', 'ac-cur-b'], patients: [{ displayName: '成员' }] });
  const ids = [];
  for (let i = 0; i < 5; i++) {
    const up = await quickUpload(h, { as: 'ac-cur-a', familyId, bytes: uniquePdf(`CUR${i}`).bytes, mediaType: 'application/pdf', fileName: `第${i}份.pdf` });
    ids.push(up.document.id);
  }
  const page = async (as, query) => {
    const r = await h.api('GET', documentsPath(familyId) + query, { as });
    return r;
  };
  const seen = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const r = await page('ac-cur-a', `?pageSize=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    ok(r, 200);
    assert.equal(r.headers['cache-control'], 'no-store');
    seen.push(...r.body.items.map(x => x.id));
    if (!r.body.nextCursor) break;
    cursor = r.body.nextCursor;
  }
  assert.deepEqual([...seen].sort(), [...ids].sort(), '翻页覆盖全部且不重复');
  assert.equal(new Set(seen).size, 5);
  const full = await page('ac-cur-a', '');
  assert.deepEqual(full.body.items.map(x => x.id), seen, '分页结果与一次取全顺序一致');
  // 游标只在同账号、同家庭、同页大小、同过滤条件下有效
  const first = await page('ac-cur-a', '?pageSize=2');
  const c = first.body.nextCursor;
  assert.ok(c);
  const invalid = [
    await page('ac-cur-a', `?pageSize=2&cursor=${encodeURIComponent(c.slice(0, -2) + 'xx')}`),
    await page('ac-cur-a', `?pageSize=2&cursor=${encodeURIComponent('not-a-cursor')}`),
    await page('ac-cur-a', `?pageSize=3&cursor=${encodeURIComponent(c)}`),
    await page('ac-cur-a', `?pageSize=2&documentType=lab_report&cursor=${encodeURIComponent(c)}`),
    await page('ac-cur-b', `?pageSize=2&cursor=${encodeURIComponent(c)}`),
    await page('ac-cur-a', `?pageSize=2&cursor=${encodeURIComponent(c)}&cursor=dup`),
  ];
  for (const r of invalid) {
    ok(r, 422);
    assert.deepEqual(r.body.violations, [{ field: 'cursor', reason: 'invalid' }]);
  }
  // 过滤参数本身非法：422 带字段路径；非法枚举、布尔、pageSize 范围
  const bad = [
    await page('ac-cur-a', '?documentType=nope'),
    await page('ac-cur-a', '?unassigned=yes'),
    await page('ac-cur-a', '?pageSize=0'),
    await page('ac-cur-a', '?pageSize=101'),
    await page('ac-cur-a', '?status=archived'),
    await page('ac-cur-a', `?patientId=abc`),
    await page('ac-cur-a', `?patientId=${familyPatient}&unassigned=true`),
  ];
  const fields = ['documentType', 'unassigned', 'pageSize', 'pageSize', 'status', 'patientId', 'unassigned'];
  bad.forEach((r, i) => {
    ok(r, 422);
    assert.equal(r.body.violations[0].field, fields[i]);
  });
  ok(await page('ac-cur-a', `?patientId=${randomUUID()}`), 404);
});
