// SLC-002 操作 11–17 的处理器：识别任务、批量确认、补录、驳回、重复候选、确认/撤销关联。
// 每步的顺序就是契约：鉴权 401（app.ts onRequest）→ JSON 语法 400 → 家庭资格 404 → 对象可见性 404
// → 字段/查询校验 422 → 幂等占用/重放 409 或 201/200 → 版本/状态冲突 409 → 写入。
// 代码里幂等占键（claimIdempotency）位于对象锁定之前：新键遇不可见对象时整笔回滚、不占键，可观察顺序与契约一致
// （同键重放只回放该账号自己的原响应，之后仍核验对象存在：记录已清除 → 404；回收站资料按通用重放规则返回原响应）。
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { ApiError, type Violation } from '../errors.js';
import { operation, validateParam } from '../contract.js';
import { fingerprint } from '../fingerprint.js';
import { withTransaction } from '../db/tx.js';
import { claimIdempotency, completeIdempotency, linkIdempotencyResource, type IdemScope } from '../db/repository.js';
import * as docs from '../db/documents.js';
import type { PartialDate } from '../db/documents.js';
import * as obs from '../db/observations.js';
import * as rec from '../db/recognition.js';
import type { RecognitionExecutor } from '../recognition/executor.js';
import type { DuplicateDetector, SourceDigest } from '../recognition/port.js';
import { fastifyPath, pathParams, single, validateIdempotentAction, validateIdempotentWrite } from './validate.js';
import { documentDetail, observationConflict, partialDateViolations, requireMembership, sendCreated, versionConflict } from './shared.js';

export interface ReviewDeps {
  pool: Pool;
  executor: RecognitionExecutor;
  detector: DuplicateDetector;
}

interface ConfirmationItem {
  observationId: string;
  expectedVersion: number;
  name?: string;
  value?: string;
  unit?: string | null;
  referenceRange?: string | null;
  flag?: string | null;
  observedOn?: PartialDate | null;
}

/** 资料在档且可见（回收站 404）；先按幂等重放/清除规则确认过记录存在的资料仍走这里拿行锁。 */
async function lockActiveDocument(client: PoolClient, familyId: string, documentId: string, accountId: string): Promise<docs.DocumentRow> {
  const doc = await docs.lockVisibleDocument(client, familyId, documentId, accountId);
  if (!doc || doc.status !== 'active') throw ApiError.notFound();
  return doc;
}

/** 人工写入给资料 version+1（关联/撤销关联对两份资料都算人工写入）。 */
const bumpDocument = (client: PoolClient, id: string, accountId: string, extra: { sql: string; params: unknown[] } = { sql: '', params: [] }): Promise<unknown> =>
  client.query(`update documents x set version = version + 1, updated_by = $2::uuid, updated_at = now()${extra.sql} where x.id = $1`, [id, accountId, ...extra.params]);

export async function reviewRoutes(app: FastifyInstance, deps: ReviewDeps): Promise<void> {
  const pool = deps.pool;
  const executor = deps.executor;

  // ---------- 11. requestRecognition（空请求体 + Idempotency-Key；任务在 API 进程内执行） ----------
  app.post(fastifyPath(operation('requestRecognition').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const key = validateIdempotentAction('requestRecognition', req);
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const scope: IdemScope = { accountId, operation: 'requestRecognition', familyId, key };
      // 没有请求体：指纹取目标资料（同一把键指向另一份资料按异 payload 处理）；契约规定请求体为空，
      // 所以空对象 `{}` 与无请求体视为同一 payload（客户端重试时序列化差异不构成幂等冲突）
      const claim = await claimIdempotency(client, scope, fingerprint({ documentId }));
      if (claim.type === 'replay') {
        const d = await docs.getVisibleDocument(client, familyId, documentId, accountId);
        if (!d) throw ApiError.notFound(); // 已清除 → 404，不回放缓存
        return { replayed: true, status: claim.status, body: claim.body, taskId: null as string | null };
      }
      const doc = await lockActiveDocument(client, familyId, documentId, accountId);
      // 状态：同资料同版本已有 queued/processing 任务 → 409（资料版本前进后可再次发起）
      if (await rec.hasActiveTaskForVersion(client, doc.id, doc.version)) throw ApiError.stateConflict();
      const task = await rec.insertTask(client, { familyId, documentId: doc.id, documentVersion: doc.version, accountId });
      await rec.setRecognitionStatus(client, doc.id, 'queued');
      const payload = rec.toTask(task);
      await completeIdempotency(client, scope, 201, payload);
      await linkIdempotencyResource(client, scope, 'document', doc.id);
      return { replayed: false, status: 201, body: payload, taskId: task.id as string | null };
    });
    // 事务提交后才执行：响应不等待识别完成
    if (result.taskId) executor.schedule(result.taskId, documentId);
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  // ---------- 12. confirmObservations（批量 1–200 整批原子，可带人工更正） ----------
  app.post(fastifyPath(operation('confirmObservations').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const { key, body } = validateIdempotentWrite('confirmObservations', req);
    const items = body.items as ConfirmationItem[];
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const scope: IdemScope = { accountId, operation: 'confirmObservations', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') {
        const d = await docs.getVisibleDocument(client, familyId, documentId, accountId);
        if (!d) throw ApiError.notFound();
        return { replayed: true, body: claim.body };
      }
      const doc = await lockActiveDocument(client, familyId, documentId, accountId);
      // 字段级：更正的日期必须是真实日历日期；同一观察值在批内重复 → 422（整批原子，无法表达对同一条的两次确认）
      const violations: Violation[] = [];
      items.forEach((it, i) => {
        violations.push(...partialDateViolations(`items.${i}.observedOn`, it.observedOn));
        if (items.findIndex(x => x.observationId === it.observationId) !== i) violations.push({ field: `items.${i}.observationId`, reason: 'invalid' });
      });
      if (violations.length) throw ApiError.validation(violations);
      // 可见性：任一项不属于本资料（他家庭/不存在/他资料）→ 整批 404
      const rows = await obs.lockDocumentObservations(client, doc.id, items.map(i => i.observationId));
      const byId = new Map(rows.map(r => [r.id, r]));
      for (const it of items) if (!byId.has(it.observationId)) throw ApiError.notFound();
      // 版本：conflict 指出第一项不符者
      for (const it of items) {
        const r = byId.get(it.observationId)!;
        if (r.version !== it.expectedVersion) throw observationConflict(r.id, it.expectedVersion, r.version);
      }
      // 状态：任一项已驳回 → 整批 409
      for (const it of items) if (byId.get(it.observationId)!.status === 'dismissed') throw ApiError.stateConflict();
      const payload = { items: [] as unknown[] };
      for (const it of items) payload.items.push(obs.toObservation(await obs.confirmObservation(client, doc.id, it.observationId, it.expectedVersion, accountId, it)));
      await completeIdempotency(client, scope, 200, payload);
      await linkIdempotencyResource(client, scope, 'document', doc.id);
      return { replayed: false, body: payload };
    });
    return reply.status(200).send(result.body);
  });

  // ---------- 13. createObservation（人工补录，创建即 confirmed） ----------
  app.post(fastifyPath(operation('createObservation').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const { key, body } = validateIdempotentWrite('createObservation', req);
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const scope: IdemScope = { accountId, operation: 'createObservation', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') {
        const d = await docs.getVisibleDocument(client, familyId, documentId, accountId);
        if (!d) throw ApiError.notFound();
        return { replayed: true, status: claim.status, body: claim.body };
      }
      const doc = await lockActiveDocument(client, familyId, documentId, accountId);
      const violations = partialDateViolations('observedOn', body.observedOn);
      if (violations.length) throw ApiError.validation(violations);
      const row = await obs.insertManualObservation(client, {
        familyId,
        documentId: doc.id,
        accountId,
        name: body.name as string,
        value: body.value as string,
        unit: (body.unit as string | null | undefined) ?? null,
        referenceRange: (body.referenceRange as string | null | undefined) ?? null,
        flag: (body.flag as string | null | undefined) ?? null,
        observedOn: (body.observedOn as PartialDate | null | undefined) ?? null,
        page: typeof body.page === 'number' ? body.page : 1,
      });
      const payload = obs.toObservation(row);
      await completeIdempotency(client, scope, 201, payload);
      await linkIdempotencyResource(client, scope, 'document', doc.id);
      return { replayed: false, status: 201, body: payload };
    });
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  // ---------- 14. dismissObservation（驳回候选；幂等） ----------
  app.post(fastifyPath(operation('dismissObservation').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, observationId } = pathParams(req, 'familyId', 'observationId');
    const { key, body } = validateIdempotentWrite('dismissObservation', req);
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const scope: IdemScope = { accountId, operation: 'dismissObservation', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') {
        const o = await obs.getVisibleObservation(client, familyId, observationId, accountId);
        if (!o) throw ApiError.notFound();
        return { replayed: true, body: claim.body };
      }
      // 可见性：观察值属于路径家庭且资料在档；锁定顺序与批量确认一致（资料行 → 观察值行）
      const peek = await obs.getVisibleObservation(client, familyId, observationId, accountId);
      if (!peek) throw ApiError.notFound();
      await lockActiveDocument(client, familyId, peek.documentId, accountId);
      const row = await obs.lockVisibleObservation(client, familyId, observationId, accountId);
      if (!row) throw ApiError.notFound();
      const expectedVersion = body.expectedVersion as number;
      if (row.version !== expectedVersion) throw observationConflict(row.id, expectedVersion, row.version);
      if (row.status === 'dismissed') throw ApiError.stateConflict();
      const payload = obs.toObservation(await obs.dismissObservation(client, row.id, expectedVersion, accountId));
      await completeIdempotency(client, scope, 200, payload);
      await linkIdempotencyResource(client, scope, 'document', row.documentId);
      return { replayed: false, body: payload };
    });
    return reply.status(200).send(result.body);
  });

  // ---------- 15. listDuplicateSuggestions（只是建议；未确认前不合并任何值） ----------
  app.get(fastifyPath(operation('listDuplicateSuggestions').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const items = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const doc = await docs.getVisibleDocument(client, familyId, documentId, accountId);
      if (!doc || doc.status !== 'active') throw ApiError.notFound();
      const sources = await docs.listSourceRefs(client, doc.id);
      const digests: SourceDigest[] = sources.map(s => ({ sha256: s.sha256, pageCount: s.pageCount }));
      const targetSha = new Set(sources.map(s => s.sha256));
      const targetSig = deps.detector.signature(digests);
      // 候选：同家庭、active、未折叠、未参与关联（作为主或重复）
      const candidates = await client.query(
        `select x.id, x.title, x.patient_value as "patientId", x.date_value as "date"
         from documents x
         where x.family_id = $1 and x.status = 'active' and x.id <> $2
           and x.duplicate_of_document_id is null
           and not exists (select 1 from duplicate_links l where l.primary_document_id = x.id or l.duplicate_document_id = x.id)
         order by x.created_at desc, x.id desc`,
        [familyId, doc.id],
      );
      if (candidates.rowCount === 0) return [];
      const srcs = await client.query(
        `select ds.document_id as "documentId", sf.sha256, sf.page_count as "pageCount"
         from document_sources ds join source_files sf on sf.id = ds.source_file_id
         where ds.document_id = any($1::uuid[]) order by ds.page_from, sf.id`,
        [candidates.rows.map(c => c.id)],
      );
      const byDoc = new Map<string, SourceDigest[]>();
      for (const s of srcs.rows as { documentId: string; sha256: string; pageCount: number }[]) byDoc.set(s.documentId, [...(byDoc.get(s.documentId) ?? []), { sha256: s.sha256, pageCount: s.pageCount }]);
      const out: { documentId: string; title: string; patientId: string | null; date: PartialDate | null; reason: 'identical_sha256' | 'similar_content'; score: number; createdAt: Date }[] = [];
      for (const c of candidates.rows as { id: string; title: string; patientId: string | null; date: PartialDate | null; created_at?: Date }[]) {
        const cs = byDoc.get(c.id) ?? [];
        if (cs.some(s => targetSha.has(s.sha256))) out.push({ documentId: c.id, title: c.title, patientId: c.patientId, date: c.date, reason: 'identical_sha256', score: 1, createdAt: c.created_at ?? new Date(0) });
        else if (deps.detector.signature(cs) === targetSig) out.push({ documentId: c.id, title: c.title, patientId: c.patientId, date: c.date, reason: 'similar_content', score: 0.8, createdAt: c.created_at ?? new Date(0) });
      }
      return out.sort((a, b) => (a.reason === b.reason ? 0 : a.reason === 'identical_sha256' ? -1 : 1)).slice(0, 100).map(({ createdAt: _c, ...rest }) => rest);
    });
    return reply.status(200).send({ items });
  });

  // ---------- 16. confirmDuplicate（两份资料都不得参与关联；两份 version 均 +1） ----------
  app.post(fastifyPath(operation('confirmDuplicate').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId } = pathParams(req, 'familyId', 'documentId');
    const { key, body } = validateIdempotentWrite('confirmDuplicate', req);
    const duplicateId = body.duplicateDocumentId as string;
    const result = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const scope: IdemScope = { accountId, operation: 'confirmDuplicate', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') {
        for (const id of [documentId, (claim.body as { duplicateDocumentId: string }).duplicateDocumentId]) {
          if (!(await docs.getVisibleDocument(client, familyId, id, accountId))) throw ApiError.notFound();
        }
        return { replayed: true, status: claim.status, body: claim.body };
      }
      // 可见性：两份都必须属于本家庭且在档；锁定按 id 排序，A←B 与 B←A 并发时不会互相等待
      const locked = new Map<string, docs.DocumentRow>();
      for (const id of [documentId, duplicateId].sort()) locked.set(id, (await lockActiveDocument(client, familyId, id, accountId)) as docs.DocumentRow);
      const primary = locked.get(documentId)!;
      const duplicate = locked.get(duplicateId)!;
      // 字段级：不能是同一份
      if (duplicateId === documentId) throw ApiError.validation([{ field: 'duplicateDocumentId', reason: 'invalid' }]);
      // 状态：一条资料同一时刻最多参与一条关联（作为主或重复）
      const linked = (d: docs.DocumentRow): boolean => d.duplicateOfDocumentId !== null || d.duplicates.length > 0;
      if (linked(primary) || linked(duplicate)) throw ApiError.stateConflict();
      // 版本：先主资料后重复资料
      const expectedVersion = body.expectedVersion as number;
      const expectedDuplicateVersion = body.expectedDuplicateVersion as number;
      if (expectedVersion !== primary.version) throw versionConflict(primary.id, expectedVersion, primary.version);
      if (expectedDuplicateVersion !== duplicate.version) throw versionConflict(duplicate.id, expectedDuplicateVersion, duplicate.version);
      // 写入：关联行 + 重复资料镜像；两份资料都是人工写入，version+1
      const confirmedAt = new Date();
      await obs.insertDuplicateLink(client, { primaryDocumentId: primary.id, duplicateDocumentId: duplicate.id, accountId, primaryVersion: primary.version + 1, duplicateVersion: duplicate.version + 1 });
      await bumpDocument(client, primary.id, accountId);
      await bumpDocument(client, duplicate.id, accountId, { sql: `, duplicate_of_document_id = $3::uuid`, params: [primary.id] });
      const payload = obs.toLink({ primaryDocumentId: primary.id, duplicateDocumentId: duplicate.id, confirmedBy: accountId, confirmedAt, primaryVersion: primary.version + 1, duplicateVersion: duplicate.version + 1 });
      await completeIdempotency(client, scope, 201, payload);
      await linkIdempotencyResource(client, scope, 'document', duplicate.id);
      return { replayed: false, status: 201, body: payload };
    });
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  // ---------- 17. removeDuplicate（查询参数 expectedVersion；两份 version 均 +1） ----------
  app.delete(fastifyPath(operation('removeDuplicate').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, documentId, duplicateDocumentId } = pathParams(req, 'familyId', 'documentId', 'duplicateDocumentId');
    const summary = await withTransaction(pool, async client => {
      await requireMembership(client, familyId, accountId);
      const primary = await docs.lockVisibleDocument(client, familyId, documentId, accountId);
      if (!primary || primary.status !== 'active') throw ApiError.notFound();
      const raw = single((req.query as Record<string, unknown>).expectedVersion);
      if (raw === undefined) throw ApiError.validation([{ field: 'expectedVersion', reason: 'required' }]);
      const v = validateParam('removeDuplicate', 'query', 'expectedVersion', raw);
      if (v.length) throw ApiError.validation(v);
      const expectedVersion = Number(raw);
      // 可见性：关联必须存在（主 = 路径资料，重复 = 路径重复资料）且重复资料在档
      const link = await obs.getDuplicateLink(client, primary.id);
      if (!link || link.primaryDocumentId !== primary.id || link.duplicateDocumentId !== duplicateDocumentId) throw ApiError.notFound();
      const duplicate = await docs.lockVisibleDocument(client, familyId, link.duplicateDocumentId, accountId);
      if (!duplicate || duplicate.status !== 'active') throw ApiError.notFound();
      if (expectedVersion !== primary.version) throw versionConflict(primary.id, expectedVersion, primary.version);
      // 写入：删关联行、清镜像；两份都是人工写入
      await obs.dissolveDuplicateLink(client, primary.id);
      await bumpDocument(client, primary.id, accountId);
      await bumpDocument(client, duplicate.id, accountId);
      return docs.toSummary((await docs.getVisibleDocument(client, familyId, duplicate.id, accountId))!);
    });
    return reply.status(200).send(summary);
  });
}
