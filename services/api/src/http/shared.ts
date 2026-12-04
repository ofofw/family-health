// SLC-002 处理器共用的小件：资格、冲突体、部分日期校验、201 响应头、资料详情组装。
import type { FastifyReply } from 'fastify';
import type { PoolClient } from 'pg';
import { ApiError, type ConflictDetail, type Violation } from '../errors.js';
import { hasActiveMembership, type Queryable } from '../db/repository.js';
import * as docs from '../db/documents.js';
import type { PartialDate } from '../db/documents.js';
import * as obs from '../db/observations.js';
import * as rec from '../db/recognition.js';

/** 家庭标识不是授权凭证：账号当前无该家庭有效资格 → 404（与家庭不存在不可区分）。 */
export async function requireMembership(client: Queryable, familyId: string, accountId: string): Promise<void> {
  if (!(await hasActiveMembership(client, familyId, accountId))) throw ApiError.notFound();
}

export function sendCreated(reply: FastifyReply, replayed: boolean, status: number, body: unknown): FastifyReply {
  return reply.header('Idempotency-Replayed', replayed ? 'true' : 'false').status(status).send(body);
}

export const versionConflict = (id: string, expectedVersion: number, currentVersion: number): ApiError =>
  ApiError.versionConflict({ resource: 'document', id, expectedVersion, currentVersion } satisfies ConflictDetail);

/** 观察值版本冲突：版本独立于资料版本，conflict.resource = observation。 */
export const observationConflict = (id: string, expectedVersion: number, currentVersion: number): ApiError =>
  ApiError.versionConflict({ resource: 'observation', id, expectedVersion, currentVersion } satisfies ConflictDetail);

export const isPartialDate = (v: unknown): v is PartialDate => typeof v === 'object' && v !== null && typeof (v as PartialDate).value === 'string';

/** 部分日期的显式校验：day 精度必须是真实日历日期（不只依赖 Schema format 注解）。 */
export function partialDateViolations(field: string, v: unknown): Violation[] {
  const p = typeof v === 'object' && v !== null ? (v as PartialDate) : null;
  if (!p || typeof p.value !== 'string' || p.precision !== 'day') return [];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.value);
  if (!m) return [{ field, reason: 'invalid' }];
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const real = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  return real ? [] : [{ field, reason: 'invalid' }];
}

/** 资料详情：未驳回的观察值、最近一次识别任务、当前参与的重复关联（调用方事务）。 */
export async function documentDetail(client: PoolClient, d: docs.DocumentRow): Promise<ReturnType<typeof docs.toDetail>> {
  const [originals, observations, task, link] = await Promise.all([
    docs.listSourceRefs(client, d.id),
    obs.listObservations(client, d.id),
    rec.latestTask(client, d.id),
    obs.getDuplicateLink(client, d.id),
  ]);
  return docs.toDetail(d, originals, {
    observations: observations.map(obs.toObservation),
    task: task ? rec.toTask(task) : null,
    link: link ? obs.toLink(link) : null,
  });
}
