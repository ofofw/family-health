// 清除任务（DEC-017 回收站 30 天）：到期资料连同原件、观察值（TASK-004 接入）与资料级幂等键墓碑一并清除；
// 过期上传会话及其键记录在到期 30 天后清除。可重复执行、每批独立事务；对象删除在提交后尽力而为，
// 残留对象由 storage.list() 与 source_files.storage_key 比对回收（本切片未启用该巡检，接口已预留）。
import type { Pool } from 'pg';
import { withTransaction } from '../db/tx.js';
import type { StoragePort } from '../storage/port.js';

const BATCH = 500;

export interface PurgeStats {
  /** 已清除的资料数。 */
  documents: number;
  /** 已删除的存储对象数。 */
  objects: number;
  /** 已清除的过期上传会话数。 */
  uploadSessions: number;
}

/** 清除回收站中到期的资料（status=deleted 且 purge_at<=now()）。 */
export async function purgeDueDocuments(pool: Pool, storage: StoragePort): Promise<{ documents: number; objects: number }> {
  let documents = 0;
  let objects = 0;
  for (;;) {
    const batch = await withTransaction(pool, async client => {
      const due = await client.query(
        `select id from documents where status = 'deleted' and purge_at <= now() order by purge_at, id limit $1 for update skip locked`,
        [BATCH],
      );
      const ids: string[] = due.rows.map(r => r.id as string);
      if (ids.length === 0) return { ids, keys: [] as string[] };
      // 原件对象：仍被其他（未清除）资料经同一 storage_key 引用则保留，只删孤儿行
      const orphan = await client.query(
        `select sf.id, sf.storage_key from source_files sf
          where sf.id in (select source_file_id from document_sources where document_id = any($1::uuid[]))
            and not exists (
              select 1 from document_sources ds join source_files o on o.id = ds.source_file_id
              where not (ds.document_id = any($1::uuid[])) and o.storage_key = sf.storage_key)`,
        [ids],
      );
      // 幂等键墓碑：只留键与请求指纹，不保留响应载荷（x-idempotency.deletion）
      await client.query(
        `update idempotency_keys k set status = 'tombstone', response_status = null, response_body = null
          from resource_idempotency r
          where r.account_id = k.account_id and r.operation = k.operation and r.family_id = k.family_id and r.key = k.key
            and r.resource_type = 'document' and r.resource_id = any($1::uuid[])`,
        [ids],
      );
      await client.query(`delete from resource_idempotency where resource_type = 'document' and resource_id = any($1::uuid[])`, [ids]);
      // document_sources 级联；观察值与重复关联表（TASK-004）必须对 documents 级联删除
      await client.query(`delete from documents where id = any($1::uuid[]) and status = 'deleted'`, [ids]);
      // 资料删除后才能删孤儿原件行（document_sources 仍引用的行受外键保护）
      await client.query(`delete from source_files where id = any($1::uuid[])`, [orphan.rows.map(r => r.id)]);
      return { ids, keys: orphan.rows.map(r => r.storage_key as string) };
    });
    if (batch.ids.length === 0) break;
    documents += batch.ids.length;
    for (const key of new Set(batch.keys)) {
      await storage.delete(key).catch(() => undefined);
      objects += 1;
    }
    if (batch.ids.length < BATCH) break;
  }
  return { documents, objects };
}

/** 清除到期超过 30 天的未保存上传会话（含尚未被惰性标记为 expired 的）及其会话级幂等键记录（x-idempotency.lifetime）。 */
export async function purgeExpiredUploadSessions(pool: Pool): Promise<number> {
  let total = 0;
  for (;;) {
    const n = await withTransaction(pool, async client => {
      const due = await client.query(
        // 到期是惰性标记的（读取时才变 expired），清除不能依赖 status：凡未保存且到期满 30 天的会话一并清除
        `select id from upload_sessions where status <> 'saved' and expires_at < now() - interval '30 days' order by expires_at, id limit $1 for update skip locked`,
        [BATCH],
      );
      const ids: string[] = due.rows.map(r => r.id as string);
      if (ids.length === 0) return 0;
      await client.query(
        `delete from idempotency_keys k using resource_idempotency r
          where r.account_id = k.account_id and r.operation = k.operation and r.family_id = k.family_id and r.key = k.key
            and r.resource_type = 'upload_session' and r.resource_id = any($1::uuid[])`,
        [ids],
      );
      await client.query(`delete from upload_sessions where id = any($1::uuid[]) and status <> 'saved'`, [ids]);
      return ids.length;
    });
    total += n;
    if (n < BATCH) break;
  }
  return total;
}

export async function runPurge(pool: Pool, storage: StoragePort): Promise<PurgeStats> {
  const d = await purgeDueDocuments(pool, storage);
  const uploadSessions = await purgeExpiredUploadSessions(pool);
  return { documents: d.documents, objects: d.objects, uploadSessions };
}
