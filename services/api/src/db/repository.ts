// 仓储层：所有 SQL 集中于此。调用方负责事务边界与授权顺序（鉴权 → 资格 → 校验 → 幂等 → 写入）。
import type { PoolClient, QueryResult } from 'pg';
import { ApiError, isUuid } from '../errors.js';

export interface Queryable {
  query(text: string, values?: unknown[]): Promise<QueryResult>;
}

export interface FamilyCreated {
  family: { id: string; displayName: string; version: number };
  currentMembership: { familyId: string; accountId: string; role: string; status: string; version: number };
}
export interface PatientRow {
  id: string;
  familyId: string;
  displayName: string;
  birthDate: string | null;
  version: number;
  createdAt: Date;
}
export interface Patient {
  id: string;
  familyId: string;
  displayName: string;
  birthDate?: string;
  version: number;
  createdAt: string;
}

export function toPatient(r: PatientRow): Patient {
  const p: Patient = { id: r.id, familyId: r.familyId, displayName: r.displayName, version: r.version, createdAt: new Date(r.createdAt).toISOString() };
  if (r.birthDate !== null && r.birthDate !== undefined) p.birthDate = r.birthDate;
  return p;
}

const PATIENT_COLUMNS = `id, family_id as "familyId", display_name as "displayName",
  to_char(birth_date, 'YYYY-MM-DD') as "birthDate", version, created_at as "createdAt"`;
const PATIENT_COLUMNS_P = `p.id, p.family_id as "familyId", p.display_name as "displayName",
  to_char(p.birth_date, 'YYYY-MM-DD') as "birthDate", p.version, p.created_at as "createdAt"`;

/** 当前账号在该家庭是否有有效资格（removed 视为无）。 */
export async function hasActiveMembership(q: Queryable, familyId: string, accountId: string): Promise<boolean> {
  if (!isUuid(familyId) || !isUuid(accountId)) return false;
  const r = await q.query(`select 1 from memberships where family_id = $1 and account_id = $2 and status = 'active'`, [familyId, accountId]);
  return (r.rowCount ?? 0) > 0;
}

export async function insertAccountIfAbsent(q: Queryable, accountId: string): Promise<void> {
  await q.query(`insert into accounts (id) values ($1) on conflict (id) do nothing`, [accountId]);
}

/** 家庭与 admin/active 资格同一事务写入；任何一步失败由调用方回滚整个事务。 */
export async function createFamilyWithAdmin(q: Queryable, accountId: string, displayName: string): Promise<FamilyCreated> {
  await insertAccountIfAbsent(q, accountId);
  const f = await q.query(`insert into families (display_name) values ($1) returning id, display_name as "displayName", version`, [displayName]);
  const fam = f.rows[0]!;
  const m = await q.query(
    `insert into memberships (family_id, account_id, role, status) values ($1, $2, 'admin', 'active')
     returning family_id as "familyId", account_id as "accountId", role, status, version`,
    [fam.id, accountId],
  );
  return { family: { id: fam.id, displayName: fam.displayName, version: fam.version }, currentMembership: m.rows[0]! };
}

export async function insertPatient(q: Queryable, familyId: string, input: { displayName: string; birthDate?: string }): Promise<Patient> {
  const r = await q.query(
    `insert into patients (family_id, display_name, birth_date) values ($1, $2, $3) returning ${PATIENT_COLUMNS}`,
    [familyId, input.displayName, input.birthDate ?? null],
  );
  return toPatient(r.rows[0] as PatientRow);
}

/** 必须同时匹配路径家庭且当前账号有资格，否则按不可见对象返回 null。 */
export async function getVisiblePatient(q: Queryable, familyId: string, patientId: string, accountId: string): Promise<Patient | null> {
  if (!isUuid(familyId) || !isUuid(patientId) || !isUuid(accountId)) return null;
  const r = await q.query(
    `select ${PATIENT_COLUMNS} from patients p
     where p.id = $1 and p.family_id = $2
       and exists (select 1 from memberships m where m.family_id = p.family_id and m.account_id = $3 and m.status = 'active')`,
    [patientId, familyId, accountId],
  );
  return r.rows[0] ? toPatient(r.rows[0] as PatientRow) : null;
}

export interface PageInput {
  pageSize: number;
  after: { createdAt: Date; id: string } | null;
  upperBound: Date | null;
}
export interface Page {
  items: PatientRow[];
  /** 下一页排序键（还有更多时非空）。 */
  nextAfter: { createdAt: Date; id: string } | null;
  upperBound: Date;
}

/** 按 (createdAt, id) 稳定排序的 keyset 分页；首屏取 now() 作为快照上界，后续页沿用。 */
export async function listPatientsPage(q: Queryable, familyId: string, accountId: string, input: PageInput): Promise<Page> {
  const r = await q.query(
    `with ub as (select cast(now() as timestamptz(3)) as t)
     select ${PATIENT_COLUMNS_P}, (select t from ub) as "upperBound"
     from patients p
     where p.family_id = $1
       and exists (select 1 from memberships m where m.family_id = p.family_id and m.account_id = $2 and m.status = 'active')
       and ($3::timestamptz is null or (p.created_at, p.id) > ($3::timestamptz, $4::uuid))
       and p.created_at <= coalesce($5::timestamptz, (select t from ub))
     order by p.created_at, p.id
     limit $6`,
    [familyId, accountId, input.after?.createdAt ?? null, input.after?.id ?? null, input.upperBound ?? null, input.pageSize + 1],
  );
  const upperBound = (r.rows[0]?.upperBound as Date | undefined) ?? new Date();
  const rows = r.rows.map(x => ({ ...x, upperBound: undefined })) as PatientRow[];
  const items = rows.slice(0, input.pageSize);
  const last = items[items.length - 1]!;
  return { items, nextAfter: rows.length > input.pageSize && last ? { createdAt: new Date(last.createdAt), id: last.id } : null, upperBound: new Date(upperBound) };
}

export interface IdemScope {
  accountId: string;
  operation: string;
  familyId: string;
  key: string;
}
export type Claim = { type: 'fresh' } | { type: 'replay'; status: number; body: unknown };

/**
 * 在调用方事务内占用幂等键。并发同键请求会在唯一索引上等待对方事务；等待超时映射为 IDEMPOTENCY_IN_PROGRESS。
 * 同键不同指纹 → IDEMPOTENCY_CONFLICT。成功占位后由 completeIdempotency 写入结果并随事务提交。
 */
export async function claimIdempotency(q: Queryable, scope: IdemScope, fingerprint: string): Promise<Claim> {
  await q.query(`set local lock_timeout = '3s'`);
  try {
    const ins = await q.query(
      `insert into idempotency_keys (account_id, operation, family_id, key, payload_fingerprint, status)
       values ($1, $2, $3, $4, $5, 'in_progress') on conflict do nothing`,
      [scope.accountId, scope.operation, scope.familyId, scope.key, fingerprint],
    );
    if (ins.rowCount === 1) return { type: 'fresh' };
  } catch (e) {
    if ((e as { code?: string }).code === '55P03') throw ApiError.idempotencyInProgress();
    throw e;
  }
  const row = await q.query(
    `select payload_fingerprint as fp, status, response_status, response_body as body
     from idempotency_keys where account_id = $1 and operation = $2 and family_id = $3 and key = $4`,
    [scope.accountId, scope.operation, scope.familyId, scope.key],
  );
  const r = row.rows[0];
  if (!r) throw ApiError.idempotencyInProgress();
  // 墓碑：所建资源已清除，同键请求一律 404、不重建（x-idempotency.deletion）
  if (r.status === 'tombstone') throw ApiError.notFound();
  if (r.status !== 'completed') throw ApiError.idempotencyInProgress();
  if (r.fp !== fingerprint) throw ApiError.idempotencyConflict();
  return { type: 'replay', status: r.response_status, body: r.body };
}

export async function completeIdempotency(q: Queryable, scope: IdemScope, status: number, body: unknown): Promise<void> {
  await q.query(
    `update idempotency_keys set status = 'completed', response_status = $5, response_body = $6::jsonb
     where account_id = $1 and operation = $2 and family_id = $3 and key = $4`,
    [scope.accountId, scope.operation, scope.familyId, scope.key, status, JSON.stringify(body)],
  );
}

export type IdemResourceType = 'document' | 'upload_session' | 'indicator_follow';

/** 把已完成的幂等键链接到所创建的资源：资源清除时据此把键记录墓碑化或一并清除。 */
export async function linkIdempotencyResource(q: Queryable, scope: IdemScope, resourceType: IdemResourceType, resourceId: string): Promise<void> {
  await q.query(
    `insert into resource_idempotency (account_id, operation, family_id, key, resource_type, resource_id) values ($1, $2, $3, $4, $5, $6)
     on conflict (account_id, operation, family_id, key) do update set resource_type = excluded.resource_type, resource_id = excluded.resource_id`,
    [scope.accountId, scope.operation, scope.familyId, scope.key, resourceType, resourceId],
  );
}

/** 资源被删除（未走清除流程）时：把链接到它的幂等键记录墓碑化，再删链接。同键重放此后的结果是 404，不会重建资源。 */
export async function tombstoneIdempotencyFor(q: Queryable, resourceType: IdemResourceType, resourceIds: string[]): Promise<number> {
  if (resourceIds.length === 0) return 0;
  const r = await q.query(
    `update idempotency_keys k set status = 'tombstone', response_status = null, response_body = null
      from resource_idempotency r
      where r.account_id = k.account_id and r.operation = k.operation and r.family_id = k.family_id and r.key = k.key
        and r.resource_type = $2 and r.resource_id = any($1::uuid[])`,
    [resourceIds, resourceType],
  );
  await q.query(`delete from resource_idempotency where resource_type = $2 and resource_id = any($1::uuid[])`, [resourceIds, resourceType]);
  return r.rowCount ?? 0;
}
