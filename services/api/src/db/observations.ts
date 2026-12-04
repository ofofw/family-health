// SLC-002 观察值与重复关联仓储。调用方负责事务边界与授权顺序（资格 → 可见性 → 校验 → 幂等 → 版本/状态 → 写入）。
import type { PoolClient } from 'pg';
import type { Queryable } from './repository.js';
import { isUuid } from '../errors.js';
import type { PartialDate } from './documents.js';

// ---------- 观察值 ----------

export type ObservationStatus = 'pending' | 'confirmed' | 'dismissed';
export type Flag = 'normal' | 'low' | 'high' | 'abnormal';

export interface ObservationRow {
  id: string;
  familyId: string;
  documentId: string;
  taskId: string | null;
  name: string;
  value: string;
  unit: string | null;
  referenceRange: string | null;
  flag: Flag | null;
  observedOn: PartialDate | null;
  page: number;
  status: ObservationStatus;
  confidence: number | null;
  confirmedBy: string | null;
  confirmedAt: Date | null;
  createdBy: string;
  updatedBy: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface Observation {
  id: string;
  documentId: string;
  familyId: string;
  name: string;
  value: string;
  unit: string | null;
  referenceRange: string | null;
  flag: Flag | null;
  observedOn: PartialDate | null;
  page: number;
  status: ObservationStatus;
  confidence: number | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  version: number;
}

const iso = (d: Date | string): string => new Date(d).toISOString();
const OBS_COLUMNS = `o.id, o.family_id as "familyId", o.document_id as "documentId", o.task_id as "taskId", o.name, o.value, o.unit,
  o.reference_range as "referenceRange", o.flag, o.observed_on as "observedOn", o.page, o.status, o.confidence,
  o.confirmed_by as "confirmedBy", o.confirmed_at as "confirmedAt", o.created_by as "createdBy", o.updated_by as "updatedBy",
  o.version, o.created_at as "createdAt", o.updated_at as "updatedAt"`;

type ObsRaw = Omit<ObservationRow, 'confidence'> & { confidence: string | number | null };
const toRow = (r: ObsRaw): ObservationRow => ({ ...r, confidence: r.confidence === null ? null : Number(r.confidence) });

export function toObservation(r: ObservationRow): Observation {
  return {
    id: r.id,
    documentId: r.documentId,
    familyId: r.familyId,
    name: r.name,
    value: r.value,
    unit: r.unit,
    referenceRange: r.referenceRange,
    flag: r.flag,
    observedOn: r.observedOn,
    page: r.page,
    status: r.status,
    confidence: r.confidence,
    confirmedBy: r.confirmedBy,
    confirmedAt: r.confirmedAt ? iso(r.confirmedAt) : null,
    version: r.version,
  };
}

/** 未驳回的观察值（pending + confirmed），按页码、创建顺序稳定排列；dismissed 不出现在任何结果集。 */
export async function listObservations(q: Queryable, documentId: string): Promise<ObservationRow[]> {
  const r = await q.query(`select ${OBS_COLUMNS} from observations o where o.document_id = $1 and o.status <> 'dismissed' order by o.page, o.created_at, o.id`, [documentId]);
  return r.rows.map(x => toRow(x as ObsRaw));
}

/** 观察值必须属于路径家庭且账号当前有资格；资料在档/回收站均可（幂等重放前确认记录未被清除）。 */
export async function getVisibleObservation(q: Queryable, familyId: string, observationId: string, accountId: string): Promise<ObservationRow | null> {
  if (!isUuid(familyId) || !isUuid(observationId) || !isUuid(accountId)) return null;
  const r = await q.query(
    `select ${OBS_COLUMNS} from observations o
     where o.id = $2 and o.family_id = $1
       and exists (select 1 from memberships m where m.family_id = o.family_id and m.account_id = $3 and m.status = 'active')`,
    [familyId, observationId, accountId],
  );
  return r.rows[0] ? toRow(r.rows[0] as ObsRaw) : null;
}

/** 事务内锁定观察值行；所属资料已删除/已清除时按不可见返回 null（回收站中的资料对一切操作 404）。 */
export async function lockVisibleObservation(client: PoolClient, familyId: string, observationId: string, accountId: string): Promise<ObservationRow | null> {
  if (!isUuid(familyId) || !isUuid(observationId) || !isUuid(accountId)) return null;
  const r = await client.query(
    `select ${OBS_COLUMNS} from observations o join documents d on d.id = o.document_id
     where o.id = $2 and o.family_id = $1 and d.status = 'active'
       and exists (select 1 from memberships m where m.family_id = o.family_id and m.account_id = $3 and m.status = 'active')
     for update of o`,
    [familyId, observationId, accountId],
  );
  return r.rows[0] ? toRow(r.rows[0] as ObsRaw) : null;
}

/** 锁定本资料下给定 id 的观察值行（批量确认；调用方已锁定资料行）；不属于本资料的 id 不出现在结果里。 */
export async function lockDocumentObservations(client: PoolClient, documentId: string, ids: string[]): Promise<ObservationRow[]> {
  const r = await client.query(
    `select ${OBS_COLUMNS} from observations o where o.document_id = $1 and o.id = any($2::uuid[]) order by o.id for update`,
    [documentId, ids],
  );
  return r.rows.map(x => toRow(x as ObsRaw));
}

/** 人工更正：给出的字段以人工值为准，未给出的保持原值。 */
export interface ObservationCorrection {
  name?: string;
  value?: string;
  unit?: string | null;
  referenceRange?: string | null;
  flag?: string | null;
  observedOn?: PartialDate | null;
}

const CORRECTIONS = ['name', 'value', 'unit', 'referenceRange', 'flag', 'observedOn'] as const;
const COLUMN: Record<(typeof CORRECTIONS)[number], string> = { name: 'name', value: 'value', unit: 'unit', referenceRange: 'reference_range', flag: 'flag', observedOn: 'observed_on' };
const CAST: Record<(typeof CORRECTIONS)[number], string> = { name: 'text', value: 'text', unit: 'text', referenceRange: 'text', flag: 'text', observedOn: 'jsonb' };

/** 确认（可带人工更正）：status→confirmed、version+1、记录确认人与时间；confidence 保持原值（人工补录为 null）。 */
export async function confirmObservation(client: PoolClient, documentId: string, id: string, expectedVersion: number, accountId: string, c: ObservationCorrection): Promise<ObservationRow> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const bind = (v: unknown): string => {
    values.push(v);
    return `$${values.length}`;
  };
  for (const f of CORRECTIONS) {
    if (c[f] === undefined) continue;
    sets.push(`${COLUMN[f]} = ${bind(f === 'observedOn' ? JSON.stringify(c[f]) : c[f])}::${CAST[f]}`);
  }
  const who = bind(accountId);
  const idP = bind(id);
  const version = bind(expectedVersion);
  const doc = bind(documentId);
  sets.push(`status = 'confirmed', confirmed_by = ${who}::uuid, confirmed_at = now(), updated_by = ${who}::uuid, version = o.version + 1, updated_at = now()`);
  const r = await client.query(`update observations o set ${sets.join(', ')} where o.id = ${idP}::uuid and o.version = ${version} and o.document_id = ${doc}::uuid returning ${OBS_COLUMNS}`, values);
  const row = r.rows[0];
  if (!row) throw new Error('confirm did not match locked observation');
  return toRow(row as ObsRaw);
}

/** 驳回：status→dismissed、version+1；不再出现在任何结果集，后续识别不再写回同一条。 */
export async function dismissObservation(client: PoolClient, id: string, expectedVersion: number, accountId: string): Promise<ObservationRow> {
  const r = await client.query(
    `update observations o set status = 'dismissed', confirmed_by = null, confirmed_at = null, updated_by = $3::uuid, version = o.version + 1, updated_at = now()
     where o.id = $1 and o.version = $2 returning ${OBS_COLUMNS}`,
    [id, expectedVersion, accountId],
  );
  const row = r.rows[0];
  if (!row) throw new Error('dismiss did not match locked observation');
  return toRow(row as ObsRaw);
}

export interface NewObservation extends ObservationCorrection {
  familyId: string;
  documentId: string;
  accountId: string;
  name: string;
  value: string;
  page: number;
}

/** 人工补录：创建即 confirmed（确认人 = 当前账号，confidence = null，version = 1）；不影响资料 version。 */
export async function insertManualObservation(client: PoolClient, n: NewObservation): Promise<ObservationRow> {
  const r = await client.query(
    `insert into observations as o (family_id, document_id, name, value, unit, reference_range, flag, observed_on, page, status, confidence,
       confirmed_by, confirmed_at, created_by, updated_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, 'confirmed', null, $10, now(), $10, $10) returning ${OBS_COLUMNS}`,
    [n.familyId, n.documentId, n.name, n.value, n.unit ?? null, n.referenceRange ?? null, n.flag ?? null, n.observedOn ? JSON.stringify(n.observedOn) : null, n.page, n.accountId],
  );
  return toRow(r.rows[0] as ObsRaw);
}

// ---------- 重复关联 ----------

export interface DuplicateLinkRow {
  primaryDocumentId: string;
  duplicateDocumentId: string;
  confirmedBy: string;
  confirmedAt: Date;
  /** 建立关联时两份资料的版本（关联后的版本）。 */
  primaryVersion: number;
  duplicateVersion: number;
}
export interface DuplicateLink {
  primaryDocumentId: string;
  duplicateDocumentId: string;
  confirmedBy: string;
  confirmedAt: string;
  primaryVersion: number;
  duplicateVersion: number;
}

const LINK_COLUMNS = `l.primary_document_id as "primaryDocumentId", l.duplicate_document_id as "duplicateDocumentId",
  l.confirmed_by as "confirmedBy", l.confirmed_at as "confirmedAt", l.primary_version as "primaryVersion", l.duplicate_version as "duplicateVersion"`;

export function toLink(r: DuplicateLinkRow): DuplicateLink {
  return { primaryDocumentId: r.primaryDocumentId, duplicateDocumentId: r.duplicateDocumentId, confirmedBy: r.confirmedBy, confirmedAt: iso(r.confirmedAt), primaryVersion: r.primaryVersion, duplicateVersion: r.duplicateVersion };
}

/** 资料当前参与的关联（作为主资料或重复资料）；没有返回 null。 */
export async function getDuplicateLink(q: Queryable, documentId: string): Promise<DuplicateLinkRow | null> {
  const r = await q.query(`select ${LINK_COLUMNS} from duplicate_links l where l.primary_document_id = $1 or l.duplicate_document_id = $1`, [documentId]);
  return r.rows[0] ? (r.rows[0] as DuplicateLinkRow) : null;
}

export async function insertDuplicateLink(q: Queryable, link: { primaryDocumentId: string; duplicateDocumentId: string; accountId: string; primaryVersion: number; duplicateVersion: number }): Promise<void> {
  await q.query(
    `insert into duplicate_links (primary_document_id, duplicate_document_id, confirmed_by, primary_version, duplicate_version) values ($1, $2, $3, $4, $5)`,
    [link.primaryDocumentId, link.duplicateDocumentId, link.accountId, link.primaryVersion, link.duplicateVersion],
  );
}

/**
 * 解除资料参与的关联（撤销或任一方删除时）：删除关联行；若它是主资料，其重复资料的镜像一并清掉
 * （调用方决定是否给受影响的重复资料 version+1）。返回受影响的重复资料 id。
 */
export async function dissolveDuplicateLink(q: Queryable, documentId: string): Promise<{ primaryDocumentId: string; duplicateDocumentId: string } | null> {
  const link = await getDuplicateLink(q, documentId);
  if (!link) return null;
  await q.query(`delete from duplicate_links l where l.duplicate_document_id = $1`, [link.duplicateDocumentId]);
  if (link.primaryDocumentId === documentId) {
    await q.query(`update documents x set duplicate_of_document_id = null where x.id = $1`, [link.duplicateDocumentId]);
  }
  return { primaryDocumentId: link.primaryDocumentId, duplicateDocumentId: link.duplicateDocumentId };
}

/** 资料作为主资料折叠的重复资料摘要（仅 active）。 */
export async function listFoldedDuplicates(q: Queryable, documentId: string): Promise<{ documentId: string; title: string }[]> {
  const r = await q.query(`select x.id as "documentId", x.title from documents x where x.duplicate_of_document_id = $1 and x.status = 'active' order by x.created_at, x.id`, [documentId]);
  return r.rows as { documentId: string; title: string }[];
}
