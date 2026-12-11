// SLC-002 操作 1–10 的处理器（上传会话 ×4、资料 ×6）；操作 11–17 见 review.ts。每步的顺序就是契约：
// 鉴权 401（app.ts onRequest）→ JSON 语法 400 → 家庭资格 404 → 对象可见性 404 → 字段/查询校验 422
// → 幂等占用/重放 409 或 201/200 → 版本/状态冲突 409 → 写入。鉴权永远先于重放与对象字段校验。
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { ApiError, isUuid, type Violation } from '../errors.js';
import { operation, validateParam } from '../contract.js';
import { CURSOR_TTL_MS, decodeCursor, encodeCursor } from '../cursor.js';
import { fingerprint } from '../fingerprint.js';
import { withTransaction } from '../db/tx.js';
import { claimIdempotency, completeIdempotency, linkIdempotencyResource, type IdemScope } from '../db/repository.js';
import * as docs from '../db/documents.js';
import * as obs from '../db/observations.js';
import { documentDetail, isPartialDate, partialDateViolations, requireMembership, sendCreated, versionConflict } from './shared.js';
import type { FailureReason, PartialDate } from '../db/documents.js';
import { headerMediaType, inspect, isMediaType, maxBytes, MAX_PDF_BYTES, type MediaType } from '../media/inspect.js';
import type { StoragePort } from '../storage/port.js';
import { fastifyPath, pathParams, single, validateIdempotentWrite, validateJsonBody } from './validate.js';

export interface DocumentDeps {
  pool: Pool;
  cursorSecret: string;
  storage: StoragePort;
}

const RETRYABLE = docs.RETRYABLE_SESSION_STATUSES;
const isRetryable = (s: docs.SessionStatus): boolean => RETRYABLE.includes(s);
const CONTENT_INVALID: Violation[] = [{ field: 'content', reason: 'invalid' }];
const CONTENT_RANGE: Violation[] = [{ field: 'content', reason: 'out_of_range' }];

/** 默认标题 = 文件名去扩展名（契约 UploadSessionCreate.fileName 说明），超长截断到 200。 */
export function defaultTitle(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  return (base.length > 0 ? base : fileName).slice(0, 200);
}

/** 客户端中途断开（请求体未发完）：会话保持可重试，不置 failed。 */
class ClientAbort extends Error {}

/** 会话已 saved 后的重放：资料必须仍可见且在档（已删除/已清除 → 404，客户端不得据此自动重传）。 */
async function replaySaved(pool: Pool, reply: FastifyReply, familyId: string, accountId: string, session: docs.UploadSessionRow): Promise<FastifyReply> {
  const document = await withTransaction(pool, async client => {
    await requireMembership(client, familyId, accountId);
    const d = session.documentId ? await docs.getVisibleDocument(client, familyId, session.documentId, accountId) : null;
    if (!d || d.status !== 'active') throw ApiError.notFound();
    return d;
  });
  reply.header('Upload-Replayed', 'true');
  return reply.status(200).send({ session: docs.toSession(session), document: docs.toSummary(document), replayed: true });
}

export async function documentRoutes(app: FastifyInstance, deps: DocumentDeps): Promise<void> {
  const pool = deps.pool;

  // ---------- 1. createUploadSession ----------
  app.post(fastifyPath(operation('createUploadSession').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId } = pathParams(req, 'familyId');
    const { key, body } = validateIdempotentWrite('createUploadSession', req);
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      // 字段级校验：媒体类型上限（DEC-015）与日期真实性；归属预设必须是本家庭患者（他家庭患者 404）
      const violations: Violation[] = [];
      if (typeof body.size === 'number' && isMediaType(body.mediaType) && body.size > maxBytes(body.mediaType)) violations.push({ field: 'size', reason: 'out_of_range' });
      violations.push(...partialDateViolations('documentDate', body.documentDate));
      if (typeof body.patientId === 'string' && isUuid(body.patientId) && !(await docs.patientBelongsToFamily(client, familyId, body.patientId))) throw ApiError.notFound();
      if (violations.length) throw ApiError.validation(violations);
      const scope: IdemScope = { accountId, operation: 'createUploadSession', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') return { replayed: true, status: claim.status, body: claim.body };
      const session = await docs.insertUploadSession(client, {
        familyId,
        accountId,
        fileName: String(body.fileName),
        mediaType: body.mediaType as MediaType,
        size: body.size as number,
        sha256: String(body.sha256),
        patientId: typeof body.patientId === 'string' ? body.patientId : null,
        documentDate: isPartialDate(body.documentDate) ? body.documentDate : null,
        documentType: typeof body.documentType === 'string' ? body.documentType : null,
      });
      const payload = docs.toSession(session);
      await completeIdempotency(client, scope, 201, payload);
      await linkIdempotencyResource(client, scope, 'upload_session', session.id);
      return { replayed: false, status: 201, body: payload };
    });
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  // ---------- 2. getUploadSession ----------
  app.get(fastifyPath(operation('getUploadSession').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, uploadSessionId } = pathParams(req, 'familyId', 'uploadSessionId');
    const session = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const s = await docs.getVisibleUploadSession(client, familyId, uploadSessionId, accountId);
      return s ? docs.expireIfDue(client, s) : null;
    });
    if (!session) throw ApiError.notFound();
    return reply.status(200).send(docs.toSession(session));
  });

  // ---------- 3. cancelUploadSession（状态迁移，无版本号；与 completeUpload 并发时先到者胜） ----------
  app.delete(fastifyPath(operation('cancelUploadSession').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, uploadSessionId } = pathParams(req, 'familyId', 'uploadSessionId');
    const session = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const locked = await docs.lockUploadSession(client, familyId, uploadSessionId, accountId);
      if (!locked) throw ApiError.notFound();
      const s = await docs.expireIfDue(client, locked);
      if (!isRetryable(s.status)) throw ApiError.stateConflict(); // saved / cancelled / expired 不可取消
      const cancelled = await docs.transitionSession(client, s.id, RETRYABLE, 'cancelled', { failureReason: null });
      if (!cancelled) throw ApiError.stateConflict();
      return cancelled;
    });
    return reply.status(200).send(docs.toSession(session));
  });

  // ---------- 4. completeUpload（流式：暂存 → 长度/SHA-256 → 可解码性 → 提交存储 → 同事务落库） ----------
  // 二进制路由单独封装：全部 Content-Type 解析为流、不缓冲请求体；长度上限由处理器按会话声明执行。
  app.register(async upload => {
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser('*', (_req, stream, done) => done(null, stream));
    upload.put(fastifyPath(operation('completeUpload').path), { bodyLimit: MAX_PDF_BYTES + 1 }, async (req, reply) => {
      const { accountId } = req.identity;
      const { familyId, uploadSessionId } = pathParams(req, 'familyId', 'uploadSessionId');
      const storage = deps.storage;
      // 失败迁移只对仍可重试的会话生效；迁移失败不影响已判定的错误码
      const fail = async (s: docs.UploadSessionRow, reason: FailureReason): Promise<void> => {
        await withTransaction(pool, c => docs.transitionSession(c, s.id, RETRYABLE, 'failed', { failureReason: reason })).catch(() => null);
      };
      // 资格 + 可见性（404）；到期按 expired；pending/failed → uploading（轮询可见进行中）
      const s0 = await withTransaction(pool, async client => {
        await requireMembership(client, familyId, accountId);
        const visible = await docs.getVisibleUploadSession(client, familyId, uploadSessionId, accountId);
        if (!visible) throw ApiError.notFound();
        const s = await docs.expireIfDue(client, visible);
        if (!isRetryable(s.status)) return s;
        return (await docs.transitionSession(client, s.id, RETRYABLE, 'uploading', { failureReason: null })) ?? s;
      });
      const retryable = isRetryable(s0.status);
      if (!retryable && s0.status !== 'saved') throw ApiError.stateConflict(); // cancelled / expired
      // Content-Type 必须等于声明；不符 422 且会话 failed(media_type_mismatch)。saved 会话不可能再收到同字节流 → 409
      if (headerMediaType(req.headers['content-type']) !== s0.mediaType) {
        if (!retryable) throw ApiError.stateConflict();
        await fail(s0, 'media_type_mismatch');
        throw ApiError.validation(CONTENT_INVALID);
      }
      const limit = Math.min(s0.declaredSize, maxBytes(s0.mediaType));
      // Content-Length 已知且超限：不必读字节直接 413（关闭连接，客户端停止发送）
      const declaredLength = Number(req.headers['content-length']);
      if (Number.isFinite(declaredLength) && declaredLength > limit) {
        await fail(s0, 'size_mismatch');
        reply.header('connection', 'close');
        throw ApiError.payloadTooLarge();
      }
      let temp: Awaited<ReturnType<StoragePort['openTemp']>>;
      try {
        temp = await storage.openTemp();
      } catch {
        await fail(s0, 'storage_unavailable');
        throw ApiError.unavailable();
      }
      const hash = createHash('sha256');
      let size = 0;
      let tooLarge = false;
      const counter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          size += chunk.length;
          if (size > limit) {
            tooLarge = true;
            cb(new Error('payload too large'));
            return;
          }
          hash.update(chunk);
          cb(null, chunk);
        },
      });
      const incoming = req.raw;
      const onAbort = () => counter.destroy(new ClientAbort());
      incoming.once('aborted', onAbort);
      incoming.once('error', onAbort);
      const written = pipeline(counter, temp.stream);
      incoming.pipe(counter);
      try {
        await written;
      } catch (e) {
        await temp.discard();
        if (tooLarge) {
          // 超限：不保留字节、会话 failed(size_mismatch)、413
          await fail(s0, 'size_mismatch');
          reply.header('connection', 'close');
          throw ApiError.payloadTooLarge();
        }
        if (e instanceof ClientAbort) throw ApiError.badRequest();
        await fail(s0, 'storage_unavailable');
        throw ApiError.unavailable();
      } finally {
        incoming.removeListener('aborted', onAbort);
        incoming.removeListener('error', onAbort);
      }
      if (!retryable) {
        // saved 会话：本次字节流的摘要等于声明摘要 → 重放同一资料；否则不同字节流 409。本次字节一律不保留
        const same = s0.declaredSha256 === hash.digest('hex');
        await temp.discard();
        if (!same) throw ApiError.stateConflict();
        return replaySaved(pool, reply, familyId, accountId, s0);
      }
      if (size !== s0.declaredSize) {
        await temp.discard();
        await fail(s0, 'size_mismatch');
        throw ApiError.validation(CONTENT_RANGE);
      }
      const sha256 = hash.digest('hex');
      if (sha256 !== s0.declaredSha256) {
        await temp.discard();
        await fail(s0, 'sha256_mismatch');
        throw ApiError.validation(CONTENT_INVALID);
      }
      // 可解码性（魔数 + 头部结构）；不通过 → failed(undecodable | too_many_pages)
      let bytes: Buffer;
      try {
        bytes = await readFile(temp.path);
      } catch {
        await temp.discard();
        await fail(s0, 'storage_unavailable');
        throw ApiError.unavailable();
      }
      const checked = inspect(bytes, s0.mediaType);
      if (!checked.ok) {
        await temp.discard();
        await fail(s0, checked.reason);
        throw ApiError.validation(checked.reason === 'too_many_pages' ? CONTENT_RANGE : CONTENT_INVALID);
      }
      // 先持久化原件（存储端口，按 sha256 寻址不可变），再同事务写元数据；存储失败 → 503 可重试
      let storageKey: string;
      try {
        storageKey = await storage.commit(temp, sha256);
      } catch {
        await temp.discard();
        await fail(s0, 'storage_unavailable');
        throw ApiError.unavailable();
      }
      const info = checked.info;
      const outcome = await withTransaction(pool, async client => {
        await requireMembership(client, familyId, accountId);
        const s = await docs.lockUploadSession(client, familyId, s0.id, accountId);
        if (!s) throw ApiError.notFound();
        if (s.status === 'saved') {
          // 同会话并发提交：同一字节流返回同一资料（replayed=true）；不同字节流先到者胜、另一方 409
          if (s.declaredSha256 === sha256) return { replayed: true, session: s, document: null };
          throw ApiError.stateConflict();
        }
        if (!isRetryable(s.status) || s.expiresAt.getTime() <= Date.now()) throw ApiError.stateConflict(); // 期间被取消/到期
        const sourceId = await docs.insertSourceFile(client, {
          sha256, mediaType: s.mediaType, sizeBytes: size, pageCount: info.pageCount, width: info.width, height: info.height, fileName: s.fileName, storageKey,
        });
        const document = await docs.insertDocumentWithSource(
          client,
          { familyId, accountId, title: defaultTitle(s.fileName), preset: { patientId: s.presetPatientId, documentDate: s.presetDocumentDate, documentType: s.presetDocumentType } },
          sourceId, s.id, info.pageCount,
        );
        const saved = await docs.transitionSession(client, s.id, RETRYABLE, 'saved', { failureReason: null, documentId: document.id });
        if (!saved) throw ApiError.stateConflict();
        return { replayed: false, session: saved, document };
      });
      if (outcome.replayed) return replaySaved(pool, reply, familyId, accountId, outcome.session);
      reply.header('Upload-Replayed', 'false');
      return reply.status(200).send({ session: docs.toSession(outcome.session), document: docs.toSummary(outcome.document!), replayed: false });
    });
  });

  // ---------- 5. listDocuments（v2 游标：绑定账号/家庭/页大小/全部过滤条件） ----------
  app.get(fastifyPath(operation('listDocuments').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId } = pathParams(req, 'familyId');
    const q = req.query as Record<string, unknown>;
    const page = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const violations: Violation[] = [];
      const raw: Record<string, string | undefined> = {};
      for (const name of ['patientId', 'unassigned', 'documentType', 'status', 'needsReview', 'includeDuplicates', 'q', 'dateFrom', 'dateTo', 'cursor', 'pageSize'] as const) {
        const v = single(q[name]);
        raw[name] = v;
        if (q[name] !== undefined && v === undefined) violations.push({ field: name, reason: 'invalid' });
        // q 去除首尾空白后为空视为未传（DEC-027），不进契约校验；其余参数（含日期）的空串沿用既有约定：required
        else if (v !== undefined && !(name === 'q' && v.trim() === '')) violations.push(...validateParam('listDocuments', 'query', name, v));
      }
      // 过滤患者必须属于本家庭，否则 404；patientId 与 unassigned=true 互斥
      if (raw.patientId && isUuid(raw.patientId) && !(await docs.patientBelongsToFamily(client, familyId, raw.patientId))) throw ApiError.notFound();
      if (raw.patientId !== undefined && raw.unassigned === 'true') violations.push({ field: 'unassigned', reason: 'invalid' });
      const pageSize = raw.pageSize === undefined ? 20 : raw.pageSize && /^(0|[1-9]\d*)$/.test(raw.pageSize) ? Number(raw.pageSize) : Number.NaN;
      // 搜索（SLC-006，AC-601/604）：q 去除首尾空白后为空视为未传；日期须是真实日历日期且 dateFrom ≤ dateTo；回收站列表不接受搜索条件
      const qTrimmed = raw.q === undefined ? null : raw.q.trim() || null;
      const dateFrom = raw.dateFrom === undefined ? null : raw.dateFrom;
      const dateTo = raw.dateTo === undefined ? null : raw.dateTo;
      // 空串已由契约校验报 required，这里只查非空值的真实日历日期（同一字段不叠报两种 reason）
      if (dateFrom !== null && dateFrom !== '' && !isCalendarDate(dateFrom)) violations.push({ field: 'dateFrom', reason: 'invalid' });
      if (dateTo !== null && dateTo !== '' && !isCalendarDate(dateTo)) violations.push({ field: 'dateTo', reason: 'invalid' });
      if (dateFrom !== null && dateTo !== null && isCalendarDate(dateFrom) && isCalendarDate(dateTo) && dateFrom > dateTo) violations.push({ field: 'dateFrom', reason: 'invalid' });
      const search: docs.DocumentSearch | null = qTrimmed === null && dateFrom === null && dateTo === null ? null : { q: qTrimmed, dateFrom, dateTo };
      if (search !== null && raw.status === 'deleted') {
        for (const name of ['q', 'dateFrom', 'dateTo'] as const) if (raw[name] !== undefined) violations.push({ field: name, reason: 'invalid' });
      }
      const filters = {
        status: raw.status ?? 'active',
        patientId: raw.patientId ?? null,
        unassigned: raw.unassigned === 'true',
        documentType: raw.documentType ?? null,
        needsReview: raw.needsReview === undefined ? null : raw.needsReview === 'true',
        includeDuplicates: raw.includeDuplicates === 'true',
        ...(search ? { q: search.q, dateFrom: search.dateFrom, dateTo: search.dateTo } : {}),
      };
      const filterDigest = createHash('sha256').update(JSON.stringify(filters)).digest('hex');
      // 游标签名、绑定与有效期任一不符 → 统一 cursor invalid；只接受本操作的 v2 游标
      const decoded = raw.cursor === undefined ? null : decodeCursor(deps.cursorSecret, raw.cursor);
      const c = decoded !== null && decoded.v === 2 ? decoded : null;
      const cursorOk =
        c !== null && !Number.isNaN(Date.parse(c.upperBound)) && !Number.isNaN(Date.parse(c.last.k)) &&
        c.accountId === accountId && c.familyId === familyId && c.pageSize === pageSize && c.filter === filterDigest && c.exp >= Date.now();
      if (raw.cursor !== undefined && !cursorOk) violations.push({ field: 'cursor', reason: 'invalid' });
      // 同一字段可同时来自契约格式校验与日历校验：合并为一条（AC-606）
      if (violations.length) {
        const seen = new Set<string>();
        throw ApiError.validation(violations.filter(v => {
          const k = `${v.field}#${v.reason}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        }));
      }
      const p = await docs.listDocumentsPage(client, familyId, accountId, {
        status: filters.status as docs.DocumentStatus,
        patientId: filters.patientId,
        unassigned: filters.unassigned,
        documentType: filters.documentType,
        needsReview: filters.needsReview,
        includeDuplicates: filters.includeDuplicates,
        pageSize,
        after: c && cursorOk ? { k: new Date(c.last.k), id: c.last.id } : null,
        upperBound: c && cursorOk ? new Date(c.upperBound) : null,
        search,
      });
      const upper = c && cursorOk ? c.upperBound : p.upperBound.toISOString();
      const nextCursor = p.nextAfter
        ? encodeCursor(deps.cursorSecret, {
            v: 2, accountId, familyId, pageSize, filter: filterDigest, upperBound: upper,
            last: { k: p.nextAfter.k.toISOString(), id: p.nextAfter.id }, exp: Date.now() + CURSOR_TTL_MS,
          })
        : null;
      return { items: p.rows.map(r => docs.toSummary(r)), nextCursor };
    });
    return reply.status(200).send(page);
  });

  // ---------- 6. getDocument ----------
  app.get(fastifyPath(operation('getDocument').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const detail = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const d = await docs.getVisibleDocument(client, familyId, documentId, accountId);
      if (!d || d.status !== 'active') throw ApiError.notFound(); // 回收站中的资料对读取统一 404
      return documentDetail(client, d);
    });
    return reply.status(200).send(detail);
  });

  // ---------- 7. getOriginalContent（字节只经存储端口回传，不进数据库） ----------
  app.get(fastifyPath(operation('getOriginalContent').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId, sourceFileId } = pathParams(req, 'familyId', 'documentId', 'sourceFileId');
    const ref = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const d = await docs.getVisibleDocument(client, familyId, documentId, accountId);
      if (!d || d.status !== 'active') throw ApiError.notFound();
      const r = await docs.getSourceRef(client, d.id, sourceFileId);
      if (!r) throw ApiError.notFound();
      return r;
    });
    let stream: NodeJS.ReadableStream | null;
    try {
      stream = await deps.storage.get(ref.storageKey);
    } catch {
      throw ApiError.unavailable();
    }
    if (!stream) throw ApiError.notFound();
    return reply
      .headers({ 'content-type': ref.mediaType, etag: `"${ref.sha256}"`, 'cache-control': 'private, no-store', 'content-length': String(ref.sizeBytes) })
      .status(200)
      .send(stream);
  });

  // ---------- 8. updateDocument（PATCH：每字段一个 action；expectedVersion 乐观并发） ----------
  app.patch(fastifyPath(operation('updateDocument').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const doc = await docs.lockVisibleDocument(client, familyId, documentId, accountId);
      if (!doc || doc.status !== 'active') throw ApiError.notFound();
      const body = validateJsonBody('updateDocument', req);
      const violations = partialDateViolations('date', (body.date as { value?: unknown } | undefined)?.value);
      if (violations.length) throw ApiError.validation(violations);
      const patch: docs.DocumentPatchInput = { expectedVersion: body.expectedVersion as number, accountId };
      if (body.title !== undefined) patch.title = body.title as string;
      for (const [key, f] of [['patient', 'patient'], ['date', 'date'], ['documentType', 'type'], ['institution', 'institution']] as const) {
        const a = body[key] as { action: string; value?: unknown } | undefined;
        if (a === undefined) continue;
        const st = doc[f];
        if (a.action === 'set') {
          // patient 的值必须是本家庭患者，否则 404
          if (f === 'patient' && !(await docs.patientBelongsToFamily(client, familyId, String(a.value)))) throw ApiError.notFound();
          patch[f] = f === 'date' ? { kind: 'set', value: a.value as PartialDate } : { kind: 'set', value: String(a.value) };
        } else if (a.action === 'accept' || a.action === 'dismiss') {
          // 前置状态：只允许 pending 且有候选，否则 422（撤回已确认值用 clear）
          if (st.status !== 'pending' || st.candidate === null) throw ApiError.validation([{ field: key, reason: 'invalid' }]);
          patch[f] = { kind: a.action };
        } else {
          patch[f] = { kind: 'clear' };
        }
      }
      if (patch.expectedVersion !== doc.version) throw versionConflict(doc.id, patch.expectedVersion, doc.version);
      const updated = await docs.applyDocumentPatch(client, doc, patch);
      return documentDetail(client, updated);
    });
    return reply.status(200).send(result);
  });

  // ---------- 9. deleteDocument（软删除：status→deleted、purgeAt=deletedAt+30 天；查询参数 expectedVersion） ----------
  app.delete(fastifyPath(operation('deleteDocument').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const summary = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const doc = await docs.lockVisibleDocument(client, familyId, documentId, accountId);
      if (!doc || doc.status !== 'active') throw ApiError.notFound();
      const raw = single((req.query as Record<string, unknown>).expectedVersion);
      if (raw === undefined) throw ApiError.validation([{ field: 'expectedVersion', reason: 'required' }]);
      const v = validateParam('deleteDocument', 'query', 'expectedVersion', raw);
      if (v.length) throw ApiError.validation(v);
      const expectedVersion = Number(raw);
      if (expectedVersion !== doc.version) throw versionConflict(doc.id, expectedVersion, doc.version);
      const summary = docs.toSummary(await docs.transitionDocument(client, doc, expectedVersion, accountId, 'deleted'));
      // 已确认的重复关联同时解除（INV-007）：作为主资料时其重复资料恢复独立，受影响资料的 version 前进
      const link = await obs.dissolveDuplicateLink(client, doc.id);
      if (link) {
        await client.query(`update documents x set version = version + 1, updated_by = $2::uuid, updated_at = now() where x.id = $1`, [
          link.primaryDocumentId === doc.id ? link.duplicateDocumentId : link.primaryDocumentId,
          accountId,
        ]);
      }
      return summary;
    });
    return reply.status(200).send(summary);
  });

  // ---------- 10. restoreDocument（清除前可恢复；幂等） ----------
  app.post(fastifyPath(operation('restoreDocument').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const { key, body } = validateIdempotentWrite('restoreDocument', req);
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const scope: IdemScope = { accountId, operation: 'restoreDocument', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') {
        // 同键同请求重放：仍先验证资料存在（已清除 → 404），不回放缓存
        const d = await docs.getVisibleDocument(client, familyId, (claim.body as { id: string }).id, accountId);
        if (!d) throw ApiError.notFound();
        return { replayed: true, status: claim.status, body: claim.body };
      }
      const doc = await docs.lockVisibleDocument(client, familyId, documentId, accountId);
      if (!doc || doc.status !== 'deleted') throw ApiError.notFound(); // 不在回收站（在档/已清除）→ 404
      const expectedVersion = body.expectedVersion as number;
      if (expectedVersion !== doc.version) throw versionConflict(doc.id, expectedVersion, doc.version);
      const summary = docs.toSummary(await docs.transitionDocument(client, doc, expectedVersion, accountId, 'active'));
      await completeIdempotency(client, scope, 200, summary);
      await linkIdempotencyResource(client, scope, 'document', doc.id);
      return { replayed: false, status: 200, body: summary };
    });
    return reply.status(result.status).send(result.body);
  });
}

/** 真实公历日期（YYYY-MM-DD）：不只依赖 Schema 的 format 注解。 */
function isCalendarDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
