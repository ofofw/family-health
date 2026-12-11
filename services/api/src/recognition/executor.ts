// 识别任务执行器：在 API 进程内运行。请求事务提交后尽快执行；完成时的写入规则见 db/recognition.ts completeTask。
// 同一资料的任务按发起顺序串行执行（后发起的总是后完成，不会出现旧任务晚到覆盖新结果）；不同资料并行。
// 进程重启时把中断的 queued/processing 任务重新入队（单进程执行器假设；多实例部署需改为外部队列）。
import type { Pool, PoolClient } from 'pg';
import type { StoragePort } from '../storage/port.js';
import { withTransaction } from '../db/tx.js';
import { listSourceRefs } from '../db/documents.js';
import type { PartialDate } from '../db/documents.js';
import * as rec from '../db/recognition.js';
import { RecognitionError, type RecognitionInput, type RecognitionPort, type RecognitionResult, type RecognizedObservation } from './port.js';

export interface ExecutorDeps {
  pool: Pool;
  storage: StoragePort;
  port: RecognitionPort;
  log: { warn(obj: unknown, msg?: string): unknown; error(obj: unknown, msg?: string): unknown };
}

const FLAGS = new Set(['normal', 'low', 'high', 'abnormal']);
const TYPES = new Set(['lab_report', 'imaging_report', 'health_check_report', 'outpatient_record', 'discharge_summary', 'prescription', 'other']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const len = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max;
/** 单页正文上限（码点）；超长视为适配器故障。 */
export const MAX_PAGE_TEXT_CHARS = 20000;

function isPartialDate(v: unknown): v is PartialDate {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as PartialDate;
  if (typeof p.value !== 'string') return false;
  if (p.precision === 'day') return /^\d{4}-\d{2}-\d{2}$/.test(p.value) && !Number.isNaN(Date.parse(p.value)) && new Date(p.value).toISOString().slice(0, 10) === p.value;
  if (p.precision === 'month') return /^\d{4}-(0[1-9]|1[0-2])$/.test(p.value);
  return p.precision === 'year' && /^\d{4}$/.test(p.value);
}

/** 识别正文页校验的输入范围：每页必须落在某个原件引用及其页段内，同一页只出现一次。 */
export type PageScope = Pick<RecognitionInput['sources'][number], 'sourceFileId' | 'pageFrom' | 'pageTo'>;

/** 端口输出必须是契约内可表达的候选；不合规视为适配器故障（recognition_unavailable），不写入任何一行。 */
export function resultViolations(result: RecognitionResult, sources: PageScope[] = []): string[] {
  const bad: string[] = [];
  const confidence = (c: unknown): boolean => typeof c === 'number' && c >= 0 && c <= 1 && Number.isFinite(c);
  const page = (p: unknown): boolean => Number.isInteger(p) && (p as number) >= 1;
  const field = (name: string, f: { value: unknown; confidence: number; page: number } | undefined, ok: (v: unknown) => boolean): void => {
    if (!f) return;
    if (!ok(f.value)) bad.push(`${name}.value`);
    if (!confidence(f.confidence)) bad.push(`${name}.confidence`);
    if (!page(f.page)) bad.push(`${name}.page`);
  };
  field('patient', result.fields.patient, v => typeof v === 'string' && UUID.test(v));
  field('date', result.fields.date, isPartialDate);
  field('type', result.fields.type, v => typeof v === 'string' && TYPES.has(v));
  field('institution', result.fields.institution, v => len(v, 120));
  result.observations.forEach((o: RecognizedObservation, i: number) => {
    if (!len(o.name, 120)) bad.push(`observations[${i}].name`);
    if (!len(o.value, 60)) bad.push(`observations[${i}].value`);
    if (!(o.unit === null || len(o.unit, 40))) bad.push(`observations[${i}].unit`);
    if (!(o.referenceRange === null || len(o.referenceRange, 80))) bad.push(`observations[${i}].referenceRange`);
    if (!(o.flag === null || FLAGS.has(o.flag))) bad.push(`observations[${i}].flag`);
    if (!(o.observedOn === null || isPartialDate(o.observedOn))) bad.push(`observations[${i}].observedOn`);
    if (!page(o.page)) bad.push(`observations[${i}].page`);
    if (!confidence(o.confidence)) bad.push(`observations[${i}].confidence`);
  });
  if (result.pages !== undefined) {
    if (!Array.isArray(result.pages)) bad.push('pages');
    else {
      const seen = new Set<string>();
      result.pages.forEach((p, i) => {
        if (typeof p !== 'object' || p === null) {
          bad.push(`pages[${i}]`);
          return;
        }
        const src = sources.find(s => s.sourceFileId === p.sourceFileId);
        if (!src) bad.push(`pages[${i}].sourceFileId`);
        if (!(Number.isInteger(p.page) && p.page >= (src?.pageFrom ?? 1) && p.page <= (src?.pageTo ?? 0))) bad.push(`pages[${i}].page`);
        if (typeof p.text !== 'string' || [...p.text].length > MAX_PAGE_TEXT_CHARS) bad.push(`pages[${i}].text`);
        const k = `${String(p.sourceFileId)}#${String(p.page)}`;
        if (seen.has(k)) bad.push(`pages[${i}]`);
        seen.add(k);
      });
    }
  }
  return bad;
}

export class RecognitionExecutor {
  private readonly inflight = new Set<Promise<void>>();
  /** 每份资料一条串行链：后发起的任务等前面的完成后再开始。 */
  private readonly chains = new Map<string, Promise<void>>();

  constructor(private readonly deps: ExecutorDeps) {}

  /** 请求事务提交后调用：不阻塞响应，尽快执行。 */
  schedule(taskId: string, documentId: string): void {
    const prior = this.chains.get(documentId) ?? Promise.resolve();
    const p: Promise<void> = prior
      .then(() => this.execute(taskId))
      .catch(e => {
        this.deps.log.error({ err: e, taskId }, 'recognition task crashed');
      })
      .finally(() => {
        this.inflight.delete(p);
        if (this.chains.get(documentId) === p) this.chains.delete(documentId);
      });
    this.inflight.add(p);
    this.chains.set(documentId, p);
  }

  /** 启动时恢复上次进程中断的任务；返回重新入队的数量。 */
  async recover(): Promise<number> {
    const stuck = await withTransaction(this.deps.pool, client => rec.requeueStuckTasks(client));
    for (const t of stuck) this.schedule(t.id, t.documentId);
    return stuck.length;
  }

  /** 关闭前等待在途任务（有上限，避免拖死进程退出）。 */
  async drain(timeoutMs = 5000): Promise<void> {
    await Promise.race([Promise.all([...this.inflight]), new Promise<void>(resolve => setTimeout(resolve, timeoutMs))]);
  }

  private async execute(taskId: string): Promise<void> {
    // 1. 认领：queued → processing；已被认领或状态已变则什么都不做
    const claimed = await withTransaction(this.deps.pool, client => rec.claimTask(client, taskId));
    if (!claimed) return;
    // 2. 读任务、原件引用与患者名录，然后在事务外调用识别端口（不占连接）
    const loaded = await withTransaction(this.deps.pool, async client => {
      const task = await rec.lockTask(client, taskId);
      if (!task) return null;
      const sources = await listSourceRefs(client, task.documentId);
      const patients = await client.query(`select id, display_name as "displayName" from patients where family_id = $1 order by created_at, id`, [task.familyId]);
      return { task, sources, patients: patients.rows as { id: string; displayName: string }[] };
    });
    if (!loaded) return;
    const input: RecognitionInput = {
      documentId: loaded.task.documentId,
      familyId: loaded.task.familyId,
      patients: loaded.patients,
      sources: loaded.sources.map(s => ({
        sourceFileId: s.id,
        sha256: s.sha256,
        mediaType: s.mediaType,
        pageCount: s.pageCount,
        pageFrom: s.pageFrom,
        pageTo: s.pageTo,
        open: async (): Promise<Buffer> => {
          try {
            const stream = await this.deps.storage.get(s.storageKey);
            if (!stream) throw new RecognitionError('source_unreadable');
            const chunks: Buffer[] = [];
            for await (const chunk of stream) chunks.push(chunk as Buffer);
            return Buffer.concat(chunks);
          } catch (e) {
            if (e instanceof RecognitionError) throw e;
            throw new RecognitionError('source_unreadable');
          }
        },
      })),
    };
    let outcome: { ok: true; result: RecognitionResult } | { ok: false; reason: rec.TaskFailure };
    try {
      const result = await this.deps.port.recognize(input);
      const bad = resultViolations(result, input.sources);
      if (bad.length) {
        this.deps.log.warn({ taskId, violations: bad.slice(0, 20) }, 'recognition port returned invalid candidates');
        outcome = { ok: false, reason: 'recognition_unavailable' };
      } else {
        outcome = { ok: true, result };
      }
    } catch (e) {
      outcome = { ok: false, reason: e instanceof RecognitionError ? e.reason : 'recognition_unavailable' };
      if (!(e instanceof RecognitionError)) this.deps.log.warn({ err: e, taskId }, 'recognition port failed');
    }
    // 3. 完成：锁定任务行与资料行后按规则写入；资料已删除/已清除则丢弃（AC-121）
    await withTransaction(this.deps.pool, async (client: PoolClient) => {
      const t = await rec.lockTask(client, taskId);
      if (!t || t.status !== 'processing') return null;
      if (!outcome.ok) {
        await rec.failTask(client, t, outcome.reason);
        return 'failed';
      }
      const { fields, observations, partial } = outcome.result;
      const clean = { ...fields };
      if (clean.date) {
        const dv = clean.date.value as PartialDate;
        clean.date = { ...clean.date, value: { precision: dv.precision, value: dv.value } };
      }
      const cleanObs = observations.map(o => ({ ...o, observedOn: o.observedOn ? { precision: o.observedOn.precision, value: o.observedOn.value } : null }));
      // 正文（SLC-006）：与候选同一事务写入；PostgreSQL 文本不能含 NUL，适配器给出的 NUL 在这里去掉
      const pages = outcome.result.pages === undefined ? undefined : outcome.result.pages.map(p => ({ sourceFileId: p.sourceFileId, page: p.page, text: p.text.replace(/\u0000/g, '') }));
      return rec.completeTask(client, t, { fields: clean, observations: cleanObs, partial: partial === true, pages }, t.requestedBy);
    });
  }
}
