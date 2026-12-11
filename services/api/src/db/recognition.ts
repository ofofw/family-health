// SLC-002 识别任务仓储：任务行、资料识别状态，以及任务完成时的候选写入规则（只写仍为 pending 的字段、
// 先删早期任务的 pending 观察值、不改资料 version）。调用方负责事务边界；执行器见 recognition/executor.ts。
import type { PoolClient } from 'pg';
import type { Queryable } from './repository.js';
import type { FieldName, RecognitionStatus } from './documents.js';
import type { RecognizedField, RecognizedObservation, RecognizedPage } from '../recognition/port.js';

export type TaskStatus = 'queued' | 'processing' | 'complete' | 'partial' | 'failed';
export type TaskFailure = 'recognition_unavailable' | 'source_unreadable' | 'document_deleted';

export interface RecognitionTaskRow {
  id: string;
  familyId: string;
  documentId: string;
  documentVersion: number;
  status: TaskStatus;
  failureReason: TaskFailure | null;
  requestedBy: string;
  requestedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

export interface RecognitionTask {
  id: string;
  documentId: string;
  documentVersion: number;
  status: TaskStatus;
  failureReason: TaskFailure | null;
  requestedBy: string;
  requestedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

const iso = (d: Date | string): string => new Date(d).toISOString();

const TASK_COLUMNS = `t.id, t.family_id as "familyId", t.document_id as "documentId", t.document_version as "documentVersion", t.status,
  t.failure_reason as "failureReason", t.requested_by as "requestedBy", t.requested_at as "requestedAt", t.started_at as "startedAt", t.completed_at as "completedAt"`;

export function toTask(r: RecognitionTaskRow): RecognitionTask {
  return {
    id: r.id,
    documentId: r.documentId,
    documentVersion: r.documentVersion,
    status: r.status,
    failureReason: r.failureReason,
    requestedBy: r.requestedBy,
    requestedAt: iso(r.requestedAt),
    startedAt: r.startedAt ? iso(r.startedAt) : null,
    completedAt: r.completedAt ? iso(r.completedAt) : null,
  };
}

export async function insertTask(q: Queryable, t: { familyId: string; documentId: string; documentVersion: number; accountId: string }): Promise<RecognitionTaskRow> {
  const r = await q.query(
    `insert into recognition_tasks as t (family_id, document_id, document_version, requested_by) values ($1, $2, $3, $4) returning ${TASK_COLUMNS}`,
    [t.familyId, t.documentId, t.documentVersion, t.accountId],
  );
  return r.rows[0] as RecognitionTaskRow;
}

/** 同资料同版本是否已有 queued/processing 任务（调用方已锁定资料行）。 */
export async function hasActiveTaskForVersion(q: Queryable, documentId: string, documentVersion: number): Promise<boolean> {
  const r = await q.query(
    `select 1 from recognition_tasks t where t.document_id = $1 and t.document_version = $2 and t.status in ('queued', 'processing') limit 1`,
    [documentId, documentVersion],
  );
  return (r.rowCount ?? 0) > 0;
}

/** 资料最近一次任务（任何状态）；从未发起返回 null。 */
export async function latestTask(q: Queryable, documentId: string): Promise<RecognitionTaskRow | null> {
  const r = await q.query(`select ${TASK_COLUMNS} from recognition_tasks t where t.document_id = $1 order by t.requested_at desc, t.id desc limit 1`, [documentId]);
  return r.rows[0] ? (r.rows[0] as RecognitionTaskRow) : null;
}

/** 只更新资料识别状态；version、updated_* 不动（识别写入不是人工写入）。 */
export async function setRecognitionStatus(q: Queryable, documentId: string, status: RecognitionStatus): Promise<void> {
  await q.query(`update documents d set recognition_status = $2 where d.id = $1`, [documentId, status]);
}

// ---------- 执行器（任务推进） ----------

/** 进程启动时恢复：上次进程中途中断遗留的 queued/processing 任务全部回到队列（执行器单进程，重启即接管）。 */
export async function requeueStuckTasks(client: PoolClient): Promise<{ id: string; documentId: string }[]> {
  const r = await client.query(
    `update recognition_tasks t set status = 'queued', started_at = null
     where t.status in ('queued', 'processing')
       and exists (select 1 from documents d where d.id = t.document_id)
     returning t.id, t.document_id as "documentId"`,
  );
  return r.rows as { id: string; documentId: string }[];
}

/** 认领：queued → processing；已被认领或状态已变返回 false。 */
export async function claimTask(client: PoolClient, taskId: string): Promise<boolean> {
  const r = await client.query(
    `update recognition_tasks t set status = 'processing', started_at = now() where t.id = $1 and t.status = 'queued' returning t.id, t.document_id`,
    [taskId],
  );
  if ((r.rowCount ?? 0) !== 1) return false;
  // 资料侧识别状态随任务前进（客户端据此显示"识别中"）
  await client.query(`update documents set recognition_status = 'processing' where id = $1 and status = 'active'`, [r.rows[0].document_id]);
  return true;
}

/** 完成阶段锁定任务行；行已不存在（资料已清除级联删除）返回 null。 */
export async function lockTask(client: PoolClient, taskId: string): Promise<RecognitionTaskRow | null> {
  const r = await client.query(`select ${TASK_COLUMNS} from recognition_tasks t where t.id = $1 for update`, [taskId]);
  return r.rows[0] ? (r.rows[0] as RecognitionTaskRow) : null;
}

export type Completion = 'complete' | 'partial' | 'discarded';

/**
 * 任务完成写入（调用方已锁定任务行，同一事务）：
 * - 资料已删除或已清除 → 任务 failed(document_deleted)，资料识别状态 failed，不写任何候选（AC-121）；
 * - 否则只往仍为 pending 的字段写候选（confirmed/dismissed 一字不动；pending 字段的旧候选被新结果替换，没有新候选即清空）；
 *   先删除早期任务留下的 pending 观察值再写入新候选；人工补录与已确认/已驳回观察值不动；资料 version 不变。
 */
export async function completeTask(
  client: PoolClient,
  task: RecognitionTaskRow,
  result: { fields: Partial<Record<FieldName, RecognizedField>>; observations: RecognizedObservation[]; partial: boolean; pages?: RecognizedPage[] },
  requestedBy: string,
): Promise<Completion> {
  const doc = await client.query(`select d.id, d.status from documents d where d.id = $1 for update`, [task.documentId]);
  const d = doc.rows[0];
  if (!d || d.status !== 'active') {
    await client.query(`update recognition_tasks t set status = 'failed', failure_reason = 'document_deleted', completed_at = now() where t.id = $1`, [task.id]);
    if (d) await client.query(`update documents x set recognition_status = 'failed' where x.id = $1`, [task.documentId]);
    return 'discarded';
  }
  const status: RecognitionStatus = result.partial ? 'partial' : 'complete';
  const candidate = (f: FieldName): string | null => {
    const c = result.fields[f];
    return c ? JSON.stringify({ value: c.value, confidence: c.confidence, page: c.page }) : null;
  };
  const rows = result.observations.map(o => ({ name: o.name, value: o.value, unit: o.unit, range: o.referenceRange, flag: o.flag, observed_on: o.observedOn, page: o.page, confidence: o.confidence }));
  await client.query(
    `with doc as (
       update documents d set
         patient_candidate = case when d.patient_status = 'pending' then $2::jsonb else d.patient_candidate end,
         date_candidate = case when d.date_status = 'pending' then $3::jsonb else d.date_candidate end,
         type_candidate = case when d.type_status = 'pending' then $4::jsonb else d.type_candidate end,
         institution_candidate = case when d.institution_status = 'pending' then $5::jsonb else d.institution_candidate end,
         recognition_status = $6
       where d.id = $1
       returning d.id
     ), cleared as (
       -- 早期任务留下的 pending 观察值：人工补录与已确认/已驳回的不动
       delete from observations o where o.document_id = $1 and o.status = 'pending'
     )
     insert into observations (family_id, document_id, task_id, name, value, unit, reference_range, flag, observed_on, page, status, confidence, created_by, updated_by)
     select $7::uuid, $1::uuid, $8::uuid, x.name, x.value, x.unit, x.range, x.flag, x.observed_on, x.page, 'pending', x.confidence, $9::uuid, $9::uuid
     from jsonb_to_recordset($10::jsonb) as x(name text, value text, unit text, range text, flag text, observed_on jsonb, page integer, confidence numeric)`,
    [task.documentId, candidate('patient'), candidate('date'), candidate('type'), candidate('institution'), status, task.familyId, task.id, requestedBy, JSON.stringify(rows)],
  );
  // 识别正文（SLC-006，INV-007）：适配器提供 pages 时整体替换该资料此前的正文；未提供时原有正文不动
  if (result.pages !== undefined) {
    await client.query(`delete from document_page_texts where document_id = $1`, [task.documentId]);
    await client.query(
      `insert into document_page_texts (document_id, source_file_id, task_id, page, text)
       select $1::uuid, x.source_file_id, $2::uuid, x.page, x.text
       from jsonb_to_recordset($3::jsonb) as x(source_file_id uuid, page integer, text text)`,
      // jsonb_to_recordset 按列名取键：这里的键必须是列名（source_file_id），不是端口的驼峰字段名
      [task.documentId, task.id, JSON.stringify(result.pages.map(p => ({ source_file_id: p.sourceFileId, page: p.page, text: p.text })))],
    );
  }
  await client.query(`update recognition_tasks t set status = $2, completed_at = now() where t.id = $1`, [task.id, status]);
  return status;
}

/** 任务失败：资料识别状态同为 failed（资料行若已清除则只更新任务）。 */
export async function failTask(client: PoolClient, task: RecognitionTaskRow, reason: TaskFailure): Promise<void> {
  await client.query(`update recognition_tasks t set status = 'failed', failure_reason = $2, completed_at = now() where t.id = $1`, [task.id, reason]);
  await client.query(`update documents d set recognition_status = 'failed' where d.id = $1`, [task.documentId]);
}
