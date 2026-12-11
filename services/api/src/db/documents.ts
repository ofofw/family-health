// SLC-002 仓储层：上传会话、原件元数据、资料与回收站。调用方负责事务边界与授权顺序
// （鉴权 → 家庭资格 404 → 对象可见性 404 → 字段校验 422 → 幂等/版本/状态 409 → 写入）。
import type { PoolClient } from 'pg';
import type { Queryable } from './repository.js';
import type { MediaType } from '../media/inspect.js';
import { isUuid } from '../errors.js';
import type { DuplicateLink, Observation } from './observations.js';
import type { RecognitionTask } from './recognition.js';

// ---------- 类型 ----------

export type SessionStatus = 'pending' | 'uploading' | 'verifying' | 'saved' | 'failed' | 'cancelled' | 'expired';
export type FailureReason = 'size_mismatch' | 'sha256_mismatch' | 'undecodable' | 'too_many_pages' | 'media_type_mismatch' | 'storage_unavailable';
export type DocumentStatus = 'active' | 'deleted';
export type FieldStatus = 'pending' | 'confirmed' | 'dismissed';
export type FieldName = 'patient' | 'date' | 'type' | 'institution';
export type RecognitionStatus = 'never' | 'queued' | 'processing' | 'complete' | 'partial' | 'failed';

export interface PartialDate {
  precision: 'day' | 'month' | 'year';
  value: string;
}
/** 候选：{value, confidence, page}；只由识别写入（TASK-004）。 */
export interface Candidate {
  value: unknown;
  confidence: number;
  page: number;
}

export interface UploadSessionRow {
  id: string;
  familyId: string;
  createdBy: string;
  fileName: string;
  mediaType: MediaType;
  declaredSize: number;
  declaredSha256: string;
  status: SessionStatus;
  failureReason: FailureReason | null;
  presetPatientId: string | null;
  presetDocumentDate: PartialDate | null;
  presetDocumentType: string | null;
  documentId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}

export interface UploadSession {
  id: string;
  familyId: string;
  status: SessionStatus;
  declared: { fileName: string; mediaType: MediaType; size: number; sha256: string };
  preset: { patientId: string | null; documentDate: PartialDate | null; documentType: string | null };
  failureReason: FailureReason | null;
  documentId: string | null;
  expiresAt: string;
  version: number;
  createdAt: string;
}

export interface FieldState {
  status: FieldStatus;
  value: unknown;
  candidate: Candidate | null;
  confirmedBy: string | null;
  confirmedAt: Date | null;
}

export type DocumentRow = {
  id: string;
  familyId: string;
  title: string;
  status: DocumentStatus;
  recognitionStatus: RecognitionStatus;
  duplicateOfDocumentId: string | null;
  duplicateOfTitle: string | null;
  duplicates: { documentId: string; title: string }[];
  deletedAt: Date | null;
  deletedBy: string | null;
  purgeAt: Date | null;
  restoredAt: Date | null;
  restoredBy: string | null;
  version: number;
  createdBy: string;
  createdAt: Date;
  updatedBy: string;
  updatedAt: Date;
  needsReview: boolean;
  match?: SearchMatch;
} & Record<FieldName, FieldState>;

/** 关键词命中（SLC-006，AC-602）：field 是实际命中的来源；snippet ≤ 200 码点；start 是命中词在 snippet 内的码点偏移。 */
export interface SearchMatch {
  field: 'title' | 'patient' | 'institution' | 'observation' | 'page_text';
  snippet: string;
  start: number;
  /** 仅正文命中给出值；其余字段按契约为 null（键总是出现）。 */
  sourceFileId: string | null;
  page: number | null;
}

export interface DocumentSummary {
  id: string;
  familyId: string;
  patientId: string | null;
  date: PartialDate | null;
  documentType: string | null;
  title: string;
  status: DocumentStatus;
  needsReview: boolean;
  recognitionStatus: RecognitionStatus;
  duplicateOf: { documentId: string; title: string } | null;
  /** 折叠在本资料名下的重复资料（仅 active）。 */
  duplicates: { documentId: string; title: string }[];
  version: number;
  createdAt: string;
  deletedAt: string | null;
  purgeAt: string | null;
  /** 仅带关键词的列表返回。 */
  match?: SearchMatch;
}

export interface SourceFileRow {
  id: string;
  sha256: string;
  mediaType: MediaType;
  sizeBytes: number;
  pageCount: number;
  width: number | null;
  height: number | null;
  fileName: string;
  storageKey: string;
  pageFrom: number;
  pageTo: number;
}

const iso = (d: Date | string): string => new Date(d).toISOString();

// ---------- 行映射 ----------

const SESSION_COLUMNS = `s.id, s.family_id as "familyId", s.created_by as "createdBy", s.file_name as "fileName", s.media_type as "mediaType",
  s.declared_size as "declaredSize", s.declared_sha256 as "declaredSha256", s.status, s.failure_reason as "failureReason",
  s.preset_patient_id as "presetPatientId", s.preset_document_date as "presetDocumentDate", s.preset_document_type as "presetDocumentType",
  s.document_id as "documentId", s.version, s.created_at as "createdAt", s.updated_at as "updatedAt", s.expires_at as "expiresAt"`;

type SessionRaw = Omit<UploadSessionRow, 'declaredSize'> & { declaredSize: string | number };
const toSessionRow = (r: SessionRaw): UploadSessionRow => ({ ...r, declaredSize: Number(r.declaredSize) });

export function toSession(r: UploadSessionRow): UploadSession {
  return {
    id: r.id,
    familyId: r.familyId,
    status: r.status,
    declared: { fileName: r.fileName, mediaType: r.mediaType, size: r.declaredSize, sha256: r.declaredSha256 },
    preset: { patientId: r.presetPatientId, documentDate: r.presetDocumentDate, documentType: r.presetDocumentType },
    failureReason: r.failureReason,
    documentId: r.documentId,
    expiresAt: iso(r.expiresAt),
    version: r.version,
    createdAt: iso(r.createdAt),
  };
}

/** 待核对：归属未确认，或存在带候选的 pending 字段，或存在 pending 观察值。 */
const NEEDS_REVIEW_SQL = `(
  d.patient_status <> 'confirmed'
  or (d.date_status = 'pending' and d.date_candidate is not null)
  or (d.type_status = 'pending' and d.type_candidate is not null)
  or (d.institution_status = 'pending' and d.institution_candidate is not null)
  or exists (select 1 from observations o where o.document_id = d.id and o.status = 'pending')
)`;
/** 被折叠为重复的资料：已确认关联的重复资料（镜像 duplicate_of_document_id 由处理器与 duplicate_links 同步写入）。 */
const FOLDED_SQL = `d.duplicate_of_document_id is not null`;

const FIELD_COLS = (f: string): string =>
  `d.${f}_value as "${f}Value", d.${f}_candidate as "${f}Candidate", d.${f}_status as "${f}Status", d.${f}_confirmed_by as "${f}ConfirmedBy", d.${f}_confirmed_at as "${f}ConfirmedAt"`;

const DOCUMENT_COLUMNS = `d.id, d.family_id as "familyId", d.title, d.status, d.recognition_status as "recognitionStatus",
  ${FIELD_COLS('patient')}, ${FIELD_COLS('date')}, ${FIELD_COLS('type')}, ${FIELD_COLS('institution')},
  d.duplicate_of_document_id as "duplicateOfDocumentId", p.title as "duplicateOfTitle",
  (select coalesce(jsonb_agg(jsonb_build_object('documentId', x.id, 'title', x.title) order by x.created_at, x.id), '[]'::jsonb)
     from documents x where x.duplicate_of_document_id = d.id and x.status = 'active') as "duplicates",
  d.deleted_at as "deletedAt", d.deleted_by as "deletedBy", d.purge_at as "purgeAt", d.restored_at as "restoredAt", d.restored_by as "restoredBy",
  d.version, d.created_by as "createdBy", d.created_at as "createdAt", d.updated_by as "updatedBy", d.updated_at as "updatedAt"`;

type FieldRaw = { [k in `${FieldName}${'Value' | 'Candidate' | 'Status' | 'ConfirmedBy' | 'ConfirmedAt'}`]: unknown };
type DocumentRaw = FieldRaw & {
  id: string; familyId: string; title: string; status: DocumentStatus; recognitionStatus: RecognitionStatus;
  duplicateOfDocumentId: string | null; duplicateOfTitle: string | null; duplicates: { documentId: string; title: string }[] | null;
  deletedAt: Date | null; deletedBy: string | null; purgeAt: Date | null; restoredAt: Date | null; restoredBy: string | null;
  version: number; createdBy: string; createdAt: Date; updatedBy: string; updatedAt: Date;
  needsReview?: boolean;
  match?: { field: string; snippet: string; start: number; sourceFileId: string | null; page: number | null } | null;
};

function needsReviewOf(d: DocumentRow): boolean {
  return d.patient.status !== 'confirmed' || (d.date.status === 'pending' && d.date.candidate !== null) || (d.type.status === 'pending' && d.type.candidate !== null) || (d.institution.status === 'pending' && d.institution.candidate !== null);
}

function toDocumentRow(raw: DocumentRaw): DocumentRow {
  const field = (f: FieldName): FieldState => ({
    status: raw[`${f}Status`] as FieldStatus,
    value: raw[`${f}Value`],
    candidate: (raw[`${f}Candidate`] as Candidate | null) ?? null,
    confirmedBy: (raw[`${f}ConfirmedBy`] as string | null) ?? null,
    confirmedAt: (raw[`${f}ConfirmedAt`] as Date | null) ?? null,
  });
  const row: DocumentRow = {
    id: raw.id,
    familyId: raw.familyId,
    title: raw.title,
    status: raw.status,
    recognitionStatus: raw.recognitionStatus,
    duplicateOfDocumentId: raw.duplicateOfDocumentId,
    duplicateOfTitle: raw.duplicateOfTitle,
    duplicates: raw.duplicates ?? [],
    deletedAt: raw.deletedAt,
    deletedBy: raw.deletedBy,
    purgeAt: raw.purgeAt,
    restoredAt: raw.restoredAt,
    restoredBy: raw.restoredBy,
    version: raw.version,
    createdBy: raw.createdBy,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
    needsReview: raw.needsReview ?? false,
    patient: field('patient'),
    date: field('date'),
    type: field('type'),
    institution: field('institution'),
  };
  row.needsReview = raw.needsReview ?? needsReviewOf(row);
  if (raw.match) {
    // 契约要求 sourceFileId、page 总是出现：仅正文命中给值，其余为 null
    row.match = { field: raw.match.field as SearchMatch['field'], snippet: raw.match.snippet, start: raw.match.start, sourceFileId: raw.match.sourceFileId ?? null, page: raw.match.page ?? null };
  }
  return row;
}

const fieldOut = (s: FieldState) => ({ status: s.status, value: s.value ?? null, candidate: s.candidate, confirmedBy: s.confirmedBy, confirmedAt: s.confirmedAt ? iso(s.confirmedAt) : null });

export function toSummary(r: DocumentRow): DocumentSummary {
  return {
    id: r.id,
    familyId: r.familyId,
    patientId: r.patient.value as string | null,
    date: r.date.value as PartialDate | null,
    documentType: r.type.value as string | null,
    title: r.title,
    status: r.status,
    needsReview: r.needsReview,
    recognitionStatus: r.recognitionStatus,
    duplicateOf: r.duplicateOfDocumentId && r.duplicateOfTitle !== null ? { documentId: r.duplicateOfDocumentId, title: r.duplicateOfTitle } : null,
    duplicates: r.duplicates,
    version: r.version,
    createdAt: iso(r.createdAt),
    deletedAt: r.deletedAt ? iso(r.deletedAt) : null,
    purgeAt: r.purgeAt ? iso(r.purgeAt) : null,
    ...(r.match ? { match: r.match } : {}),
  };
}

export interface DocumentDetailExtra {
  observations: Observation[];
  task: RecognitionTask | null;
  link: DuplicateLink | null;
}

export function toDetail(r: DocumentRow, originals: SourceFileRow[], extra: DocumentDetailExtra) {
  return {
    ...toSummary(r),
    fields: { patient: fieldOut(r.patient), date: fieldOut(r.date), documentType: fieldOut(r.type), institution: fieldOut(r.institution) },
    originals: originals.map(o => ({
      sourceFileId: o.id,
      fileName: o.fileName,
      mediaType: o.mediaType,
      size: o.sizeBytes,
      sha256: o.sha256,
      pageCount: o.pageCount,
      pageFrom: o.pageFrom,
      pageTo: o.pageTo,
    })),
    observations: extra.observations,
    recognition: { status: r.recognitionStatus, task: extra.task },
    duplicateLink: extra.link,
  };
}

// ---------- 上传会话 ----------

const SESSION_VISIBLE = `from upload_sessions s
  where s.id = $2 and s.family_id = $1
    and exists (select 1 from memberships m where m.family_id = s.family_id and m.account_id = $3 and m.status = 'active')`;

export interface UploadPreset {
  patientId: string | null;
  documentDate: PartialDate | null;
  documentType: string | null;
}

export interface NewUploadSession extends UploadPreset {
  familyId: string;
  accountId: string;
  fileName: string;
  mediaType: MediaType;
  size: number;
  sha256: string;
}

export async function insertUploadSession(q: Queryable, s: NewUploadSession): Promise<UploadSessionRow> {
  const r = await q.query(
    `insert into upload_sessions as s (family_id, created_by, file_name, media_type, declared_size, declared_sha256,
       preset_patient_id, preset_document_date, preset_document_type, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, now() + interval '24 hours')
     returning ${SESSION_COLUMNS}`,
    [s.familyId, s.accountId, s.fileName, s.mediaType, s.size, s.sha256, s.patientId, s.documentDate ? JSON.stringify(s.documentDate) : null, s.documentType],
  );
  return toSessionRow(r.rows[0] as SessionRaw);
}

/** 会话必须属于路径家庭且账号当前有资格，否则 null（与不存在不可区分）。 */
export async function getVisibleUploadSession(q: Queryable, familyId: string, sessionId: string, accountId: string): Promise<UploadSessionRow | null> {
  if (!isUuid(familyId) || !isUuid(sessionId) || !isUuid(accountId)) return null;
  const r = await q.query(`select ${SESSION_COLUMNS} ${SESSION_VISIBLE}`, [familyId, sessionId, accountId]);
  return r.rows[0] ? toSessionRow(r.rows[0] as SessionRaw) : null;
}

/** 可再次提交或取消的会话状态。 */
export const RETRYABLE_SESSION_STATUSES: SessionStatus[] = ['pending', 'uploading', 'verifying', 'failed'];

/** 事务内按可见范围锁定会话行（并发提交/取消在此串行化）；不可见返回 null。 */
export async function lockUploadSession(client: PoolClient, familyId: string, sessionId: string, accountId: string): Promise<UploadSessionRow | null> {
  if (!isUuid(familyId) || !isUuid(sessionId) || !isUuid(accountId)) return null;
  const r = await client.query(`select ${SESSION_COLUMNS} ${SESSION_VISIBLE} for update of s`, [familyId, sessionId, accountId]);
  return r.rows[0] ? toSessionRow(r.rows[0] as SessionRaw) : null;
}

/** 到期未完成的会话按 expired 处理（惰性标记）：返回对调用方生效的会话状态。 */
export async function expireIfDue(q: Queryable, s: UploadSessionRow): Promise<UploadSessionRow> {
  if (!RETRYABLE_SESSION_STATUSES.includes(s.status) || s.expiresAt.getTime() > Date.now()) return s;
  const r = await q.query(
    `update upload_sessions s set status = 'expired', failure_reason = null, version = s.version + 1, updated_at = now()
     where s.id = $1 and s.status = any($2::text[]) returning ${SESSION_COLUMNS}`,
    [s.id, RETRYABLE_SESSION_STATUSES],
  );
  return r.rows[0] ? toSessionRow(r.rows[0] as SessionRaw) : s;
}

/** 状态流转（仅当当前状态在 from 内且未到期）：version+1；返回更新后的行，未匹配返回 null。 */
export async function transitionSession(
  q: Queryable,
  id: string,
  from: SessionStatus[],
  to: SessionStatus,
  extra: { failureReason?: FailureReason | null; documentId?: string | null } = {},
): Promise<UploadSessionRow | null> {
  const r = await q.query(
    `update upload_sessions s set status = $3::text,
       failure_reason = case when $4::boolean then $5::text else s.failure_reason end,
       document_id = coalesce($6::uuid, s.document_id), version = s.version + 1, updated_at = now()
     where s.id = $1 and s.status = any($2::text[]) and s.expires_at > now()
     returning ${SESSION_COLUMNS}`,
    [id, from, to, extra.failureReason !== undefined, extra.failureReason ?? null, extra.documentId ?? null],
  );
  return r.rows[0] ? toSessionRow(r.rows[0] as SessionRaw) : null;
}

// ---------- 原件与资料 ----------

export interface NewSourceFile {
  sha256: string;
  mediaType: MediaType;
  sizeBytes: number;
  pageCount: number;
  width: number | null;
  height: number | null;
  fileName: string;
  storageKey: string;
}

export async function insertSourceFile(q: Queryable, f: NewSourceFile): Promise<string> {
  const r = await q.query(
    `insert into source_files (sha256, media_type, size_bytes, page_count, width, height, file_name, storage_key)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [f.sha256, f.mediaType, f.sizeBytes, f.pageCount, f.width, f.height, f.fileName, f.storageKey],
  );
  return r.rows[0].id as string;
}

export interface NewDocument {
  familyId: string;
  accountId: string;
  title: string;
  preset: UploadPreset;
}

const DOCUMENT_FROM = `from documents d left join documents p on p.id = d.duplicate_of_document_id`;
/** 主查询快照看不到数据修改 CTE 写入的表行：读 CTE 的 RETURNING 输出（含 d.* 全部列），仅重复关联标题仍需回表。 */
const DOCUMENT_FROM_CTE = (name: string) => `from ${name} d left join documents p on p.id = d.duplicate_of_document_id`;

/**
 * 资料 + 原件引用（调用方事务）。预设值作为人工确认值（确认人为上传者）。
 * 会话的 document_id 与 status='saved' 由随后的 transitionSession 一次写入（表级 check 要求二者同时成立）。
 */
export async function insertDocumentWithSource(q: Queryable, d: NewDocument, sourceFileId: string, sessionId: string, pageCount: number): Promise<DocumentRow> {
  await q.query(`insert into accounts (id) values ($1) on conflict (id) do nothing`, [d.accountId]);
  const r = await q.query(
    `with doc as (
       insert into documents (family_id, title, status, institution_status, created_by, updated_by,
         patient_value, patient_status, patient_confirmed_by, patient_confirmed_at,
         date_value, date_status, date_confirmed_by, date_confirmed_at,
         type_value, type_status, type_confirmed_by, type_confirmed_at)
       values ($1, $2, 'active', 'pending', $3, $3,
         $4::uuid, case when $4::uuid is null then 'pending' else 'confirmed' end, case when $4::uuid is null then null else $3::uuid end, case when $4::uuid is null then null else now() end,
         $5::jsonb, case when $5::jsonb is null then 'pending' else 'confirmed' end, case when $5::jsonb is null then null else $3::uuid end, case when $5::jsonb is null then null else now() end,
         $6::text, case when $6::text is null then 'pending' else 'confirmed' end, case when $6::text is null then null else $3::uuid end, case when $6::text is null then null else now() end)
       returning *
     ), src as (
       insert into document_sources (document_id, source_file_id, upload_session_id, page_from, page_to)
       select id, $7::uuid, $8::uuid, 1, $9 from doc
     )
     -- 主查询的快照看不到 CTE 内新插入的行，只能经 doc 的 RETURNING 输出读取新资料
     select ${DOCUMENT_COLUMNS}, ${NEEDS_REVIEW_SQL} as "needsReview" ${DOCUMENT_FROM_CTE('doc')}`,
    [d.familyId, d.title, d.accountId, d.preset.patientId, d.preset.documentDate ? JSON.stringify(d.preset.documentDate) : null, d.preset.documentType, sourceFileId, sessionId, pageCount],
  );
  return toDocumentRow(r.rows[0] as DocumentRaw);
}

const DOCUMENT_VISIBLE = `${DOCUMENT_FROM}
  where d.id = $2 and d.family_id = $1
    and exists (select 1 from memberships m where m.family_id = d.family_id and m.account_id = $3 and m.status = 'active')`;

/** 资料必须属于路径家庭且账号当前有资格，否则 null；回收站中的资料由调用方按操作决定是否 404。 */
export async function getVisibleDocument(q: Queryable, familyId: string, documentId: string, accountId: string): Promise<DocumentRow | null> {
  if (!isUuid(familyId) || !isUuid(documentId) || !isUuid(accountId)) return null;
  const r = await q.query(`select ${DOCUMENT_COLUMNS}, ${NEEDS_REVIEW_SQL} as "needsReview" ${DOCUMENT_VISIBLE}`, [familyId, documentId, accountId]);
  return r.rows[0] ? toDocumentRow(r.rows[0] as DocumentRaw) : null;
}

/** 事务内锁定资料行（修改/删除/恢复的乐观并发在此串行化）。 */
export async function lockVisibleDocument(client: PoolClient, familyId: string, documentId: string, accountId: string): Promise<DocumentRow | null> {
  if (!isUuid(familyId) || !isUuid(documentId) || !isUuid(accountId)) return null;
  const r = await client.query(`select ${DOCUMENT_COLUMNS}, ${NEEDS_REVIEW_SQL} as "needsReview" ${DOCUMENT_VISIBLE} for update of d`, [familyId, documentId, accountId]);
  return r.rows[0] ? toDocumentRow(r.rows[0] as DocumentRaw) : null;
}

const SOURCE_REF_COLS = `sf.id, sf.sha256, sf.media_type as "mediaType", sf.size_bytes as "sizeBytes", sf.page_count as "pageCount",
  sf.width, sf.height, sf.file_name as "fileName", sf.storage_key as "storageKey", ds.page_from as "pageFrom", ds.page_to as "pageTo"`;
const SOURCE_REF_FROM = `from document_sources ds join source_files sf on sf.id = ds.source_file_id`;

type SourceRaw = Omit<SourceFileRow, 'sizeBytes'> & { sizeBytes: string | number };
const toSourceRow = (x: SourceRaw): SourceFileRow => ({ ...x, sizeBytes: Number(x.sizeBytes) });

export async function listSourceRefs(q: Queryable, documentId: string): Promise<SourceFileRow[]> {
  const r = await q.query(`select ${SOURCE_REF_COLS} ${SOURCE_REF_FROM} where ds.document_id = $1 order by ds.page_from, sf.id`, [documentId]);
  return r.rows.map(x => toSourceRow(x as SourceRaw));
}

/** 原件必须属于路径资料；返回元数据行（含 storageKey），不存在返回 null。 */
export async function getSourceRef(q: Queryable, documentId: string, sourceFileId: string): Promise<SourceFileRow | null> {
  if (!isUuid(documentId) || !isUuid(sourceFileId)) return null;
  const r = await q.query(`select ${SOURCE_REF_COLS} ${SOURCE_REF_FROM} where ds.document_id = $1 and ds.source_file_id = $2`, [documentId, sourceFileId]);
  return r.rows[0] ? toSourceRow(r.rows[0] as SourceRaw) : null;
}

// ---------- 人工修改 ----------

export type FieldChange = { kind: 'set'; value: string | PartialDate } | { kind: 'accept' } | { kind: 'dismiss' } | { kind: 'clear' };
export interface DocumentPatchInput {
  expectedVersion: number;
  accountId: string;
  title?: string;
  patient?: FieldChange;
  date?: FieldChange;
  type?: FieldChange;
  institution?: FieldChange;
}

const VALUE_CAST: Record<FieldName, string> = { patient: 'uuid', date: 'jsonb', type: 'text', institution: 'text' };

/**
 * 应用人工修改（调用方已锁定行并校验 expectedVersion、accept/dismiss 前置状态与 patient 归属）。
 * set → confirmed（记录确认人与时间，候选清空）；accept → 候选值转正；dismiss → dismissed 清空；clear → pending 清空。
 */
export async function applyDocumentPatch(client: PoolClient, doc: DocumentRow, input: DocumentPatchInput): Promise<DocumentRow> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const bind = (v: unknown): string => {
    values.push(v);
    return `$${values.length}`;
  };
  for (const f of ['patient', 'date', 'type', 'institution'] as FieldName[]) {
    const change = input[f];
    if (!change) continue;
    const cast = VALUE_CAST[f];
    if (change.kind === 'set') {
      const v = bind(f === 'date' ? JSON.stringify(change.value) : change.value);
      const who = bind(input.accountId);
      sets.push(`${f}_value = ${v}::${cast}, ${f}_candidate = null, ${f}_status = 'confirmed', ${f}_confirmed_by = ${who}::uuid, ${f}_confirmed_at = now()`);
    } else if (change.kind === 'accept') {
      const who = bind(input.accountId);
      sets.push(`${f}_value = (${f}_candidate->>'value')::${cast}, ${f}_candidate = null, ${f}_status = 'confirmed', ${f}_confirmed_by = ${who}::uuid, ${f}_confirmed_at = now()`);
    } else {
      sets.push(`${f}_value = null, ${f}_candidate = null, ${f}_status = '${change.kind === 'dismiss' ? 'dismissed' : 'pending'}', ${f}_confirmed_by = null, ${f}_confirmed_at = null`);
    }
  }
  if (input.title !== undefined) sets.push(`title = ${bind(input.title)}`);
  const updater = bind(input.accountId);
  sets.push(`version = version + 1, updated_by = ${updater}::uuid, updated_at = now()`);
  const id = bind(doc.id);
  const version = bind(input.expectedVersion);
  const r = await client.query(
    `with updated as (
       update documents d set ${sets.join(', ')} where d.id = ${id}::uuid and d.version = ${version} and d.status = 'active'
       returning d.*
     )
     -- 主查询快照看不到本语句的更新，必须读 CTE 的 RETURNING 输出
     select ${DOCUMENT_COLUMNS}, ${NEEDS_REVIEW_SQL} as "needsReview" ${DOCUMENT_FROM_CTE('updated')}`,
    values,
  );
  const row = r.rows[0];
  if (!row) throw new Error('patch did not match locked document');
  return toDocumentRow(row as DocumentRaw);
}

/** 回收站流转：进入（deleted，purgeAt=now()+30 天）或恢复（active）；已确认的重复关联由处理器在同一事务内解除。 */
export async function transitionDocument(client: PoolClient, doc: DocumentRow, expectedVersion: number, accountId: string, to: DocumentStatus): Promise<DocumentRow> {
  const r = await client.query(
    `with updated as (
       update documents d set
         status = $4,
         deleted_at = case when $4 = 'deleted' then now() else null end,
         deleted_by = case when $4 = 'deleted' then $5::uuid else null end,
         purge_at = case when $4 = 'deleted' then now() + interval '30 days' else null end,
         restored_at = case when $4 = 'active' then now() else d.restored_at end,
         restored_by = case when $4 = 'active' then $5::uuid else d.restored_by end,
         duplicate_of_document_id = case when $4 = 'deleted' then null else d.duplicate_of_document_id end,
         version = d.version + 1, updated_by = $5::uuid, updated_at = now()
       where d.id = $1 and d.version = $2 and d.status = $3
       returning d.*
     )
     -- 主查询快照看不到本语句的更新，必须读 CTE 的 RETURNING 输出
     select ${DOCUMENT_COLUMNS}, ${NEEDS_REVIEW_SQL} as "needsReview" ${DOCUMENT_FROM_CTE('updated')}`,
    [doc.id, expectedVersion, to === 'deleted' ? 'active' : 'deleted', to, accountId],
  );
  const row = r.rows[0];
  if (!row) throw new Error('transition did not match locked document');
  return toDocumentRow(row as DocumentRaw);
}

// ---------- 列表 ----------

export interface DocumentPageInput {
  status: DocumentStatus;
  patientId: string | null;
  unassigned: boolean;
  documentType: string | null;
  needsReview: boolean | null;
  includeDuplicates: boolean;
  pageSize: number;
  after: { k: Date; id: string } | null;
  upperBound: Date | null;
  /** 搜索条件（SLC-006，AC-601/604）；null 表示不带搜索的列表。 */
  search: DocumentSearch | null;
}

export interface DocumentPage {
  rows: DocumentRow[];
  nextAfter: { k: Date; id: string } | null;
  upperBound: Date;
}

/** 列表的可见范围：家庭内全部在档/回收站资料，账号当前有资格。 */
const DOCUMENT_LIST_FROM = `${DOCUMENT_FROM}
  where d.family_id = $1
    and exists (select 1 from memberships m where m.family_id = d.family_id and m.account_id = $2 and m.status = 'active')`;

/** 搜索条件（SLC-006）：q 为去除首尾空白后的字面子串（长度已由处理器校验）；日期为闭区间端点（YYYY-MM-DD），null 表示该端不限。 */
export interface DocumentSearch {
  q: string | null;
  dateFrom: string | null;
  dateTo: string | null;
}

const isMonthEnd = (d: string): boolean => Number(d.slice(8, 10)) === new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();

/** 日期区间按精度展开（AC-604）：日精度按 ISO 字符串比较；月/年精度换成整月/整年序号，只有整体落在区间内才命中。 */
export interface DateBounds {
  dayFrom: string;
  dayTo: string;
  monthFrom: number;
  monthTo: number;
  yearFrom: number;
  yearTo: number;
}
export function dateBounds(s: DocumentSearch): DateBounds {
  const ym = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
  return {
    dayFrom: s.dateFrom ?? '0000-00-00',
    dayTo: s.dateTo ?? '9999-99-99',
    monthFrom: s.dateFrom ? ym(s.dateFrom) + (s.dateFrom.slice(8, 10) === '01' ? 0 : 1) : -1e9,
    monthTo: s.dateTo ? ym(s.dateTo) - (isMonthEnd(s.dateTo) ? 0 : 1) : 1e9,
    yearFrom: s.dateFrom ? Number(s.dateFrom.slice(0, 4)) + (s.dateFrom.slice(5) === '01-01' ? 0 : 1) : -1e9,
    yearTo: s.dateTo ? Number(s.dateTo.slice(0, 4)) - (s.dateTo.slice(5) === '12-31' ? 0 : 1) : 1e9,
  };
}

/** 关键词命中（AC-602）：五类来源按优先级并列取第一条；start 是命中词在该来源文本中的码点偏移（0 起），-1 表示未命中。
 *  大小写不敏感：关键词与来源文本都用数据库 lower() 小写后再比较（同一个函数作用于两侧，不依赖进程的区域设置）。
 *  正文片段从命中词前最多 60 个码点起、总长不超过 200 个码点，片段内偏移同源计算；片段与偏移都基于原文。
 *  自检：命中词必须原样落在 snippet 的 start 处（小写化若改变长度，偏移会漂移——此时按未命中处理，宁可漏报不可错报）。 */
const LQ = '(select lq from k)';
const MATCH_SQL = `(select jsonb_build_object('field', m.field, 'snippet', m.snippet, 'start', m.start, 'sourceFileId', m.source_file_id, 'page', m.page)
  from (
    select 1 as pri, 'title'::text as field, d.title as snippet, position(${LQ} in lower(d.title)) - 1 as start, null::uuid as source_file_id, null::integer as page
    union all
    select 2, 'patient'::text, p.display_name, position(${LQ} in lower(p.display_name)) - 1, null::uuid, null::integer
      from patients p where p.id = d.patient_value and d.patient_status = 'confirmed'
    union all
    select 3, 'institution'::text, d.institution_value, position(${LQ} in lower(d.institution_value)) - 1, null::uuid, null::integer
      where d.institution_status = 'confirmed'
    union all
    (select 4, 'observation'::text, o.name, position(${LQ} in lower(o.name)) - 1, null::uuid, null::integer
      from observations o where o.document_id = d.id and o.status = 'confirmed' and position(${LQ} in lower(o.name)) > 0
      order by o.page nulls last, o.created_at, o.id limit 1)
    union all
    (select 5, 'page_text'::text, substr(t.text, s.from, 200), position(${LQ} in lower(t.text)) - s.from, t.source_file_id, t.page
      from document_page_texts t
      join document_sources ds on ds.document_id = t.document_id and ds.source_file_id = t.source_file_id and t.page between ds.page_from and ds.page_to
      cross join lateral (select greatest(position(${LQ} in lower(t.text)) - 60, 1) as from) s
      where t.document_id = d.id and position(${LQ} in lower(t.text)) > 0
      order by ds.page_from, t.source_file_id, t.page limit 1)
  ) m
  where m.start >= 0 and lower(substr(m.snippet, m.start + 1, char_length(${LQ}))) = ${LQ}
  order by m.pri limit 1) as "match"`;

/** 日期区间（占位 $o–$o+6：日/月/年的起止与「是否给定任一端」）：任一端给定后，未知日期与区间外的日期都不命中。
 *  只按日期筛选时走原查询，参数紧接列表参数（o=13）；带关键词时 $13 是关键词（o=14）。 */
const dateFilterSql = (o: number): string => `(
  not $${o + 6}::boolean or case d.date_value->>'precision'
    when 'day' then (d.date_value->>'value') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and (d.date_value->>'value') >= $${o}::text and (d.date_value->>'value') <= $${o + 1}::text
    when 'month' then (d.date_value->>'value') ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      and substr(d.date_value->>'value', 1, 4)::int * 12 + substr(d.date_value->>'value', 6, 2)::int - 1 between $${o + 2}::int and $${o + 3}::int
    when 'year' then (d.date_value->>'value') ~ '^[0-9]{4}$'
      and (d.date_value->>'value')::int between $${o + 4}::int and $${o + 5}::int
    else false
  end)`;
/** 日期过滤参数：日/月/年的起止，末位是「是否给定任一端」——两端都未给时不筛日期（未知日期的资料照常列出）。 */
const dateFilterArgs = (s: DocumentSearch): unknown[] => {
  const b = dateBounds(s);
  return [b.dayFrom, b.dayTo, b.monthFrom, b.monthTo, b.yearFrom, b.yearTo, s.dateFrom !== null || s.dateTo !== null];
};

/** 在档按 (createdAt, id) 降序、回收站按 (purgeAt, id) 升序的 keyset 分页；首屏取 now() 为快照上界。
 *  不带搜索的查询保持原样；带关键词时先按全部条件与日期区间取候选，再由命中子查询过滤（AC-601）。 */
export async function listDocumentsPage(q: Queryable, familyId: string, accountId: string, input: DocumentPageInput): Promise<DocumentPage> {
  const active = input.status === 'active';
  const key = active ? 'd.created_at' : 'd.purge_at';
  const s = input.search;
  const search = s && (s.q !== null || s.dateFrom !== null || s.dateTo !== null) ? s : null;
  const listArgs = [familyId, accountId, input.status, input.patientId, input.unassigned, input.documentType, input.needsReview, input.includeDuplicates, active ? input.upperBound ?? null : null, input.after?.k ?? null, input.after?.id ?? null, input.pageSize + 1];
  const filters = `and d.status = $3
       and ($4::uuid is null or d.patient_value = $4)
       and (not $5::boolean or d.patient_value is null)
       and ($6::text is null or d.type_value = $6)
       and ($7::boolean is null or ${NEEDS_REVIEW_SQL} = $7)
       and ($8::boolean or not (${FOLDED_SQL}))
       and ($9::timestamptz is null or d.created_at <= $9)
       and ($10::timestamptz is null or (${key}, d.id) ${active ? '<' : '>'} ($10::timestamptz, $11::uuid))`;
  const order = `order by ${key} ${active ? 'desc' : 'asc'}, d.id ${active ? 'desc' : 'asc'}
     limit $12`;
  // 不带关键词：原查询（可追加日期区间）
  if (search === null || search.q === null) {
    const r = await q.query(
      `with ub as (select cast(now() as timestamptz(3)) as t)
     select ${DOCUMENT_COLUMNS}, ${NEEDS_REVIEW_SQL} as "needsReview", (select t from ub) as "upperBound"
     ${DOCUMENT_LIST_FROM}
       ${filters}
       ${search ? `and ${dateFilterSql(13)}` : ''}
     ${order}`,
      search ? [...listArgs, ...dateFilterArgs(search)] : listArgs,
    );
    return toDocumentPage(r.rows as ListedRaw[], input, active);
  }
  // 带关键词：候选行先带全部过滤条件，再由命中子查询过滤
  const r = await q.query(
    `with ub as (select cast(now() as timestamptz(3)) as t), k as (select lower($13::text) as lq)
     select x.* from (
       select ${DOCUMENT_COLUMNS}, ${NEEDS_REVIEW_SQL} as "needsReview", (select t from ub) as "upperBound", ${MATCH_SQL}
       ${DOCUMENT_LIST_FROM}
       ${filters}
       and ${dateFilterSql(14)}
     ) x
     where x."match" is not null
     order by x."${active ? 'createdAt' : 'purgeAt'}" ${active ? 'desc' : 'asc'}, x.id ${active ? 'desc' : 'asc'}
     limit $12`,
    [...listArgs, search.q, ...dateFilterArgs(search)],
  );
  return toDocumentPage(r.rows as ListedRaw[], input, active);
}

type ListedRaw = DocumentRaw & { upperBound: Date };

function toDocumentPage(raw: ListedRaw[], input: DocumentPageInput, active: boolean): DocumentPage {
  const upperBound = (raw[0]?.upperBound as Date | undefined) ?? new Date();
  const all = raw.map(({ upperBound: _u, ...x }) => toDocumentRow(x));
  const rows = all.slice(0, input.pageSize);
  const last = rows[rows.length - 1];
  const lastKey = last ? (active ? last.createdAt : last.purgeAt) : null;
  return { rows, nextAfter: all.length > input.pageSize && last && lastKey ? { k: new Date(lastKey), id: last.id } : null, upperBound: new Date(upperBound) };
}

/** 患者是否属于家庭（归属预设与 set 动作的目标检查；他家庭患者与不存在不可区分）。 */
export async function patientBelongsToFamily(q: Queryable, familyId: string, patientId: string): Promise<boolean> {
  if (!isUuid(familyId) || !isUuid(patientId)) return false;
  const r = await q.query(`select 1 from patients where id = $1 and family_id = $2`, [patientId, familyId]);
  return (r.rowCount ?? 0) > 0;
}
