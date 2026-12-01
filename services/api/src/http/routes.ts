// 四个操作的处理器。每步的顺序就是契约：
// 鉴权 401（app.ts onRequest）→ JSON 语法 400 → 家庭资格 404 → 幂等键与字段校验 422
// → 幂等占用/重放 409 或 201 → 写入。鉴权永远先于重放与对象字段校验，避免泄露不可见对象。
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { ApiError, isUuid, NIL_UUID, type Violation } from '../errors.js';
import { operation, parameter, validateBody, validateParam } from '../contract.js';
import { CURSOR_TTL_MS, decodeCursor, encodeCursor } from '../cursor.js';
import { fingerprint } from '../fingerprint.js';
import { withTransaction } from '../db/tx.js';
import {
  claimIdempotency,
  completeIdempotency,
  createFamilyWithAdmin,
  getVisiblePatient,
  hasActiveMembership,
  insertPatient,
  listPatientsPage,
  toPatient,
  type IdemScope,
} from '../db/repository.js';

interface Deps {
  pool: Pool;
  cursorSecret: string;
}
type CreateOp = 'createFamily' | 'createPatient';

/** OpenAPI 路径模板 `{id}` → Fastify 路径 `:id`。 */
const fastifyPath = (openapiPath: string): string => openapiPath.replace(/\{([^/}]+)\}/g, ':$1');
const single = (raw: unknown): string | undefined => (typeof raw === 'string' ? raw : undefined);
const paramSchema = (op: 'createFamily' | 'createPatient' | 'listPatients', location: 'header' | 'query', name: string) =>
  parameter(op, location)[name]!.schema;

/** 幂等键头 + 请求体校验，聚合为一次 422。未知字段由 additionalProperties:false 拒绝。 */
function validateWrite(op: CreateOp, req: FastifyRequest): { key: string; body: Record<string, unknown> } {
  // 空请求体（Content-Type 为 JSON 却无内容）无法解析为 JSON → 400，与语法错误同等对待
  if (req.body === undefined) throw ApiError.badRequest();
  const violations: Violation[] = [];
  const raw = req.headers['idempotency-key'];
  if (raw === undefined) violations.push({ field: 'Idempotency-Key', reason: 'required' });
  else if (Array.isArray(raw)) violations.push({ field: 'Idempotency-Key', reason: 'invalid' });
  else violations.push(...validateParam(op, 'header', 'Idempotency-Key', raw));
  violations.push(...validateBody(op, req.body));
  if (violations.length) throw ApiError.validation(violations);
  return { key: raw as string, body: req.body as Record<string, unknown> };
}

const todayUtc = () => new Date().toISOString().slice(0, 10);

/** birthDate 的显式校验：真实日历日期且不晚于服务端 UTC 当前日期（不只依赖 Schema format 注解）。 */
function birthDateViolations(body: Record<string, unknown>): Violation[] {
  const v = body.birthDate;
  if (typeof v !== 'string') return [];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return [{ field: 'birthDate', reason: 'invalid' }];
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const realCalendar = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  return realCalendar && v <= todayUtc() ? [] : [{ field: 'birthDate', reason: 'invalid' }];
}

function parseBirthDate(body: Record<string, unknown>): string | undefined {
  return typeof body.birthDate === 'string' ? body.birthDate : undefined;
}

function sendCreated(reply: FastifyReply, replayed: boolean, status: number, body: unknown): FastifyReply {
  return reply.header('Idempotency-Replayed', replayed ? 'true' : 'false').status(status).send(body);
}

export function registerRoutes(app: FastifyInstance, deps: Deps): void {
  app.post(fastifyPath(operation('createFamily').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { key, body } = validateWrite('createFamily', req);
    const scope: IdemScope = { accountId, operation: 'createFamily', familyId: NIL_UUID, key };
    const fp = fingerprint(body);
    const result = await withTransaction(deps.pool, async client => {
      const claim = await claimIdempotency(client, scope, fp);
      if (claim.type === 'replay') {
        // 重放前重新验证当前会话对所创建家庭的资格（AC-006、INV-008）；无资格 → 404，不回放缓存。
        const familyId = (claim.body as { family: { id: string } }).family.id;
        if (!(await hasActiveMembership(client, familyId, accountId))) throw ApiError.notFound();
        return { replayed: true, status: claim.status, body: claim.body };
      }
      const created = await createFamilyWithAdmin(client, accountId, String(body.displayName));
      await completeIdempotency(client, scope, 201, created);
      return { replayed: false, status: 201, body: created };
    });
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  app.post(fastifyPath(operation('createPatient').path), async (req, reply) => {
    const { accountId } = req.identity;
    const familyId = single((req.params as Record<string, unknown>).familyId) ?? '';
    const result = await withTransaction(deps.pool, async client => {
      if (!(await hasActiveMembership(client, familyId, accountId))) throw ApiError.notFound(); // 404 先于 422/409
      const { key, body } = validateWrite('createPatient', req);
      const violations = birthDateViolations(body);
      if (violations.length) throw ApiError.validation(violations);
      const scope: IdemScope = { accountId, operation: 'createPatient', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') return { replayed: true, status: claim.status, body: claim.body };
      const patient = await insertPatient(client, familyId, { displayName: String(body.displayName), birthDate: parseBirthDate(body) });
      await completeIdempotency(client, scope, 201, patient);
      return { replayed: false, status: 201, body: patient };
    });
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  app.get(fastifyPath(operation('listPatients').path), async (req, reply) => {
    const { accountId } = req.identity;
    const familyId = single((req.params as Record<string, unknown>).familyId) ?? '';
    const q = req.query as Record<string, unknown>;
    const pageSizeRaw = single(q.pageSize);
    const cursorRaw = single(q.cursor);
    const page = await withTransaction(deps.pool, async client => {
      if (!(await hasActiveMembership(client, familyId, accountId))) throw ApiError.notFound(); // 先校验家庭资格，再谈游标
      const violations: Violation[] = [];
      if (q.pageSize !== undefined) violations.push(...(pageSizeRaw === undefined ? [{ field: 'pageSize', reason: 'invalid' } as Violation] : validateParam('listPatients', 'query', 'pageSize', pageSizeRaw)));
      if (q.cursor !== undefined && cursorRaw === undefined) violations.push({ field: 'cursor', reason: 'invalid' });
      const pageSize = pageSizeRaw === undefined ? 20 : pageSizeRaw && /^(0|[1-9]\d*)$/.test(pageSizeRaw) ? Number(pageSizeRaw) : Number.NaN;
      // 游标签名、绑定（账号/家庭/页大小）与有效期任一不符 → 统一 cursor invalid；与 pageSize 的错误聚合为一次 422
      const c = cursorRaw === undefined ? null : decodeCursor(deps.cursorSecret, cursorRaw);
      const cursorOk =
        c !== null && !Number.isNaN(Date.parse(c.upperBound)) && !Number.isNaN(Date.parse(c.last.createdAt)) &&
        c.accountId === accountId && c.familyId === familyId && c.pageSize === pageSize && c.exp >= Date.now();
      if (cursorRaw !== undefined && !cursorOk) violations.push({ field: 'cursor', reason: 'invalid' });
      if (violations.length) throw ApiError.validation(violations);
      let after: { createdAt: Date; id: string } | null = null;
      let upperBoundIso: string | null = null;
      if (c && cursorOk) {
        after = { createdAt: new Date(c.last.createdAt), id: c.last.id };
        upperBoundIso = c.upperBound;
      }
      const p = await listPatientsPage(client, familyId, accountId, { pageSize, after, upperBound: upperBoundIso ? new Date(upperBoundIso) : null });
      const upper = upperBoundIso ?? p.upperBound.toISOString();
      const nextCursor = p.nextAfter
        ? encodeCursor(deps.cursorSecret, { v: 1, accountId, familyId, pageSize, upperBound: upper, last: { createdAt: p.nextAfter.createdAt.toISOString(), id: p.nextAfter.id }, exp: Date.now() + CURSOR_TTL_MS })
        : null;
      return { items: p.items.map(toPatient), nextCursor };
    });
    return reply.status(200).send(page);
  });

  app.get(fastifyPath(operation('getPatient').path), async (req, reply) => {
    const { accountId } = req.identity;
    const params = req.params as Record<string, unknown>;
    const familyId = single(params.familyId) ?? '';
    const patientId = single(params.patientId) ?? '';
    if (!isUuid(familyId) || !isUuid(patientId)) throw ApiError.notFound();
    const patient = await withTransaction(deps.pool, client => getVisiblePatient(client, familyId, patientId, accountId));
    if (!patient) throw ApiError.notFound(); // 其他家庭的患者与不存在的患者不可区分
    return reply.status(200).send(patient);
  });
}
