// SLC-006 处理器：指标分组、已确认结果与关注项。每步的顺序就是契约：
// 鉴权 401（app.ts onRequest）→ JSON 语法 400 → 家庭资格 404 → 患者可见性 404 → 字段/查询校验 422
// → 幂等占用/重放 409 或 201 → 状态冲突 409 → 写入。
// 关注项是账号私有的（DEC-026）：读写都以调用者账号为准，其他成员的关注既不可见也不可取消。
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { ApiError, isUuid, type Violation } from '../errors.js';
import { operation, validateParam } from '../contract.js';
import { CURSOR_TTL_MS, decodeCursor, encodeCursor } from '../cursor.js';
import { fingerprint } from '../fingerprint.js';
import { withTransaction } from '../db/tx.js';
import { claimIdempotency, completeIdempotency, linkIdempotencyResource, tombstoneIdempotencyFor, type IdemScope, type Queryable } from '../db/repository.js';
import * as docs from '../db/documents.js';
import type { PartialDate } from '../db/documents.js';
import * as ind from '../db/indicators.js';
import { fastifyPath, pathParams, single, validateIdempotentWrite } from './validate.js';
import { requireMembership, sendCreated } from './shared.js';

export interface IndicatorDeps {
  pool: Pool;
  cursorSecret: string;
}

type IndicatorLatest = ind.IndicatorLatest;

interface IndicatorGroupOut extends ind.IndicatorGroupRow {
  followedByCaller: boolean;
}

interface IndicatorResultOut {
  observationId: string;
  document: { documentId: string; title: string };
  value: string;
  numericValue: string | null;
  observedOn: PartialDate | null;
  plottable: boolean;
  referenceRange: string | null;
  flag: ind.ResultRow['flag'];
  source: { sourceFileId: string; page: number } | null;
}

interface FollowOut {
  id: string;
  familyId: string;
  patientId: string;
  name: string;
  unit: string | null;
  createdAt: string;
  latest: IndicatorLatest | null;
}

const groupOut = (g: ind.IndicatorGroupRow): IndicatorGroupOut => ({ ...g, followedByCaller: g.followId !== null });

const followOut = (f: ind.FollowRow): FollowOut => ({
  id: f.id,
  familyId: f.familyId,
  patientId: f.patientId,
  name: f.name,
  unit: f.unit,
  createdAt: new Date(f.createdAt).toISOString(),
  latest: f.latest,
});

/** 可画散点的数值：仅完整十进制（^-?\d+(\.\d+)?$），不换算单位、不解析区间；其余为 null。 */
const DECIMAL = /^-?\d+(\.\d+)?$/;
const numericValueOf = (value: string): string | null => (DECIMAL.test(value) ? value : null);

/** 结果排序（与数据库截断时的取舍互为正逆序）：日精度按日期，月/年精度折算成该区间的第一天，未知日期排最后；起始日相同按观察值 id 升序。 */
function resultSortKey(r: { observedOn: PartialDate | null }): string | null {
  const p = r.observedOn;
  if (!p) return null;
  return p.precision === 'day' ? p.value : p.precision === 'month' ? `${p.value}-01` : `${p.value}-01-01`;
}

function compareResults(a: ind.ResultRow, b: ind.ResultRow): number {
  const ka = resultSortKey(a);
  const kb = resultSortKey(b);
  if (ka !== kb) {
    if (ka === null) return 1;
    if (kb === null) return -1;
    return ka < kb ? -1 : 1;
  }
  return a.observationId < b.observationId ? -1 : a.observationId > b.observationId ? 1 : 0;
}

const resultOut = (r: ind.ResultRow): IndicatorResultOut => ({
  observationId: r.observationId,
  document: { documentId: r.documentId, title: r.title },
  value: r.value,
  numericValue: numericValueOf(r.value),
  observedOn: r.observedOn,
  plottable: r.observedOn?.precision === 'day' && numericValueOf(r.value) !== null,
  referenceRange: r.referenceRange,
  flag: r.flag,
  // 原件定位：资料只有一份原件、且观察值页码落在它覆盖的页段内时给出，否则由客户端打开原件列表
  source: r.sourceCount === 1 && r.sourceFileId !== null ? { sourceFileId: r.sourceFileId, page: r.page } : null,
});

/** 家庭资格 → 患者可见性：任一不满足都是同一个 404（患者标识不是授权凭证）。 */
async function requirePatient(client: Queryable, familyId: string, accountId: string, patientId: string): Promise<void> {
  await requireMembership(client, familyId, accountId);
  if (!isUuid(patientId) || !(await docs.patientBelongsToFamily(client, familyId, patientId))) throw ApiError.notFound();
}

export async function indicatorRoutes(app: FastifyInstance, deps: IndicatorDeps): Promise<void> {
  const pool = deps.pool;

  // ---------- 1. listIndicators（v3 游标：绑定账号/家庭/患者/页大小；无快照上界） ----------
  app.get(fastifyPath(operation('listIndicators').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, patientId } = pathParams(req, 'familyId', 'patientId');
    const q = req.query as Record<string, unknown>;
    const page = await withTransaction(pool, async client => {
      await requirePatient(client, familyId, accountId, patientId);
      const violations: Violation[] = [];
      const raw: Record<string, string | undefined> = {};
      for (const name of ['cursor', 'pageSize'] as const) {
        const v = single(q[name]);
        raw[name] = v;
        if (q[name] !== undefined && v === undefined) violations.push({ field: name, reason: 'invalid' });
        else if (v !== undefined) violations.push(...validateParam('listIndicators', 'query', name, v));
      }
      const pageSize = raw.pageSize === undefined ? 20 : raw.pageSize && /^(0|[1-9]\d*)$/.test(raw.pageSize) ? Number(raw.pageSize) : Number.NaN;
      // 篡改、跨账号/家庭/患者、页大小不一致、过期 → 统一 cursor invalid；只接受本操作的 v3 游标
      const decoded = raw.cursor === undefined ? null : decodeCursor(deps.cursorSecret, raw.cursor);
      const c = decoded !== null && decoded.v === 3 ? decoded : null;
      const cursorOk =
        c !== null && c.accountId === accountId && c.familyId === familyId && c.patientId === patientId && c.pageSize === pageSize && c.exp >= Date.now();
      if (raw.cursor !== undefined && !cursorOk) violations.push({ field: 'cursor', reason: 'invalid' });
      if (violations.length) throw ApiError.validation(violations);
      const p = await ind.listIndicatorGroups(client, familyId, accountId, patientId, {
        pageSize,
        after: c && cursorOk ? { name: c.last.name, unit: c.last.unit } : null,
      });
      const nextCursor = p.nextAfter
        ? encodeCursor(deps.cursorSecret, { v: 3, accountId, familyId, patientId, pageSize, last: p.nextAfter, exp: Date.now() + CURSOR_TTL_MS })
        : null;
      return { items: p.groups.map(groupOut), nextCursor };
    });
    return reply.status(200).send(page);
  });

  // ---------- 2. getIndicatorResults（不翻页：最多 1000 项，超出标 truncated） ----------
  app.get(fastifyPath(operation('getIndicatorResults').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, patientId } = pathParams(req, 'familyId', 'patientId');
    const q = req.query as Record<string, unknown>;
    const body = await withTransaction(pool, async client => {
      await requirePatient(client, familyId, accountId, patientId);
      const violations: Violation[] = [];
      const raw: Record<string, string | undefined> = {};
      for (const name of ['name', 'unit'] as const) {
        const v = single(q[name]);
        raw[name] = v;
        if (q[name] === undefined) continue;
        if (v === undefined) violations.push({ field: name, reason: 'invalid' });
        else violations.push(...validateParam('getIndicatorResults', 'query', name, v));
      }
      if (raw.name === undefined) violations.push({ field: 'name', reason: 'required' });
      if (violations.length) throw ApiError.validation(violations);
      // 分组 = 项目名 + 单位（无单位是一种分组）；该患者当前没有这个分组的已确认结果 → 404
      const g = await ind.listGroupResults(client, familyId, accountId, patientId, raw.name!, raw.unit === undefined ? null : raw.unit!);
      if (!g.exists) throw ApiError.notFound();
      // 数据库按日期倒序取 1001 行判断截断：超出时保留最近的 1000 条，再按时间正序输出（同一套排序键，截掉的是最早的一端）
      const truncated = g.rows.length > 1000;
      const rows = (truncated ? g.rows.slice(0, 1000) : g.rows).sort(compareResults);
      return {
        name: raw.name!,
        unit: raw.unit === undefined ? null : raw.unit!,
        followedByCaller: g.followId !== null,
        followId: g.followId,
        results: rows.map(resultOut),
        truncated,
      };
    });
    return reply.status(200).send(body);
  });

  // ---------- 3. listFollows（只有调用者自己的关注项） ----------
  app.get(fastifyPath(operation('listFollows').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, patientId } = pathParams(req, 'familyId', 'patientId');
    const items = await withTransaction(pool, async client => {
      await requirePatient(client, familyId, accountId, patientId);
      return (await ind.listFollows(client, familyId, accountId, patientId)).map(followOut);
    });
    return reply.status(200).send({ items });
  });

  // ---------- 4. followIndicator（幂等；每个患者每账号上限 50 项） ----------
  app.post(fastifyPath(operation('followIndicator').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, patientId } = pathParams(req, 'familyId', 'patientId');
    const result = await withTransaction(pool, async client => {
      await requirePatient(client, familyId, accountId, patientId);
      const { key, body } = validateIdempotentWrite('followIndicator', req);
      const scope: IdemScope = { accountId, operation: 'followIndicator', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      // 重放：返回首次结果（关注项此后已被取消时，键已墓碑化，claimIdempotency 回 404，不重建）
      if (claim.type === 'replay') return { replayed: true, status: claim.status, body: claim.body };
      const name = body.name as string;
      const unit = (body.unit ?? null) as string | null;
      // 只能关注该患者当前已有已确认结果的分组：项目名不存在 → name；项目名存在但单位不同 → unit
      const presence = await ind.groupPresence(client, familyId, patientId, name, unit);
      if (!presence.byName) throw ApiError.validation([{ field: 'name', reason: 'invalid' }]);
      if (!presence.exact) throw ApiError.validation([{ field: 'unit', reason: 'invalid' }]);
      const inserted = await ind.insertFollow(client, { familyId, accountId, patientId, name, unit });
      if (inserted.type === 'limit') throw ApiError.validation([{ field: 'name', reason: 'out_of_range' }]);
      if (inserted.type === 'duplicate') throw ApiError.stateConflict();
      const payload = followOut({ ...inserted.row, latest: await ind.latestOfGroup(client, familyId, patientId, name, unit) });
      await completeIdempotency(client, scope, 201, payload);
      await linkIdempotencyResource(client, scope, 'indicator_follow', inserted.row.id);
      return { replayed: false, status: 201, body: payload };
    });
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  // ---------- 5. unfollowIndicator（返回取消后的列表；只作用于调用者自己的关注项） ----------
  app.delete(fastifyPath(operation('unfollowIndicator').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, patientId, followId } = pathParams(req, 'familyId', 'patientId', 'followId');
    const items = await withTransaction(pool, async client => {
      await requirePatient(client, familyId, accountId, patientId);
      const deleted = isUuid(followId) ? await ind.deleteFollow(client, { familyId, accountId, patientId, followId }) : null;
      // 不存在，或属于其他账号/患者：同一个 404
      if (!deleted) throw ApiError.notFound();
      await tombstoneIdempotencyFor(client, 'indicator_follow', [deleted]);
      return (await ind.listFollows(client, familyId, accountId, patientId)).map(followOut);
    });
    return reply.status(200).send({ items });
  });
}
