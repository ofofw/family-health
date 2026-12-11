// SLC-006 仓储层：指标分组、已确认结果与关注项。调用方负责事务边界与授权顺序
// （鉴权 → 家庭资格 404 → 患者可见性 404 → 字段校验 422 → 幂等/状态 409 → 写入）。
// 分组与结果只统计「在档、未被折叠为重复的资料上的已确认观察值」；关注项只存选择，不复制读数（DEC-026）。
import type { Queryable } from './repository.js';
import type { PartialDate } from './documents.js';
import type { Flag } from './observations.js';

/** 最近一次结果：仅日精度；日期字段整体替换为 day 精度，避免把月/年冒充成某一天。 */
export interface IndicatorLatest {
  value: string;
  observedOn: PartialDate;
  document: { documentId: string; title: string };
}

export interface IndicatorGroupRow {
  name: string;
  unit: string | null;
  resultCount: number;
  latest: IndicatorLatest | null;
  /** 当前账号在该患者名下对这一分组的关注项。 */
  followId: string | null;
}

export interface ResultRow {
  observationId: string;
  documentId: string;
  title: string;
  value: string;
  observedOn: PartialDate | null;
  referenceRange: string | null;
  flag: Flag | null;
  page: number;
  /** 资料名下的原件总数与覆盖该页的原件（source 只在恰好一个原件时给出）。 */
  sourceCount: number;
  sourceFileId: string | null;
}

export interface FollowRow {
  id: string;
  familyId: string;
  patientId: string;
  name: string;
  unit: string | null;
  createdAt: Date;
  latest: IndicatorLatest | null;
}

/** 已确认结果的范围（$1 = familyId，$2 = patientId）。 */
const ELIGIBLE_SQL = `select o.id, o.name, o.unit, o.value, o.observed_on, o.reference_range, o.flag, o.page, o.document_id, d.title, o.created_at
  from observations o join documents d on d.id = o.document_id
  where d.family_id = $1 and d.patient_value = $2::uuid and d.status = 'active' and d.duplicate_of_document_id is null and o.status = 'confirmed'`;

/** 某分组的最近一次日精度结果：检查日期最大，同日多条取观察值 id 最小者（IndicatorLatest）。 */
const LATEST_SQL = (a: string): string => `(select jsonb_build_object(
    'value', e.value,
    'observedOn', jsonb_build_object('precision', 'day', 'value', e.observed_on->>'value'),
    'document', jsonb_build_object('documentId', e.document_id, 'title', e.title))
  from eligible e
  where e.name = ${a}.name and e.unit is not distinct from ${a}.unit and e.observed_on->>'precision' = 'day' and e.observed_on->>'value' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  order by e.observed_on->>'value' desc, e.id asc limit 1)`;

/** 当前账号在某患者名下对某分组的关注项 id（$n 由调用处的参数序号决定）。 */
const FOLLOW_ID_SQL = (a: string, n: { account: number; patient: number }): string =>
  `(select f.id from indicator_follows f where f.account_id = $${n.account} and f.patient_id = $${n.patient}::uuid and f.name = ${a}.name and f.unit is not distinct from ${a}.unit)`;

/** 分组排序：name 升序、无单位在前、unit 升序。比较一律用 C 排序规则（码点序），不随数据库区域设置变化。 */
const GROUP_ORDER = 'order by g.name collate "C", (g.unit is null) desc, g.unit collate "C"';

export interface GroupPage {
  groups: IndicatorGroupRow[];
  nextAfter: { name: string; unit: string | null } | null;
}

/** 一页指标分组（$4–$6 为上一页最后一项的排序键；无快照上界，后续页实时生效）。 */
export async function listIndicatorGroups(
  client: Queryable,
  familyId: string,
  accountId: string,
  patientId: string,
  input: { pageSize: number; after: { name: string; unit: string | null } | null },
): Promise<GroupPage> {
  const after = input.after;
  const r = await client.query(
    `with eligible as (${ELIGIBLE_SQL}), g as (select name, unit, count(*)::int as result_count from eligible group by name, unit)
     select g.name, g.unit, g.result_count as "resultCount", ${LATEST_SQL('g')} as latest, ${FOLLOW_ID_SQL('g', { account: 3, patient: 2 })} as "followId"
     from g
     where $4::text is null
       or (g.name collate "C") > ($4::text collate "C")
       or ((g.name collate "C") = ($4::text collate "C") and g.unit is not null and ($5::boolean or (g.unit collate "C") > ($6::text collate "C")))
     ${GROUP_ORDER}
     limit $7`,
    [familyId, patientId, accountId, after?.name ?? null, after !== null && after.unit === null, after?.unit ?? null, input.pageSize + 1],
  );
  const all = r.rows.map((x: { name: string; unit: string | null; resultCount: number; latest: IndicatorLatest | null; followId: string | null }) => ({
    name: x.name,
    unit: x.unit,
    resultCount: Number(x.resultCount),
    latest: x.latest ?? null,
    followId: x.followId ?? null,
  }));
  const groups = all.slice(0, input.pageSize);
  const last = groups[groups.length - 1];
  return { groups, nextAfter: all.length > input.pageSize && last ? { name: last.name, unit: last.unit } : null };
}

export interface GroupResults {
  /** 该分组当前是否至少有一个已确认结果。 */
  exists: boolean;
  rows: ResultRow[];
  followId: string | null;
}

/**
 * 某分组的全部已确认结果：按日期倒序取 1001 行以判断截断（契约 results 最多 1000 项）。
 * 排序键把月/年精度折算成该区间的第一天，未知日期排最后；同日按观察值 id。截断时保留倒序的前 1000 行，
 * 即「起始日最新者优先、同日 id 较大者优先、未知日期最先截去」（切片 getIndicatorResults）；调用方再按正序输出。
 */
export async function listGroupResults(client: Queryable, familyId: string, accountId: string, patientId: string, name: string, unit: string | null): Promise<GroupResults> {
  const r = await client.query(
    `with eligible as (${ELIGIBLE_SQL} and o.name = $3 and o.unit is not distinct from $4::text)
     select e.id as "observationId", e.document_id as "documentId", e.title, e.value, e.observed_on as "observedOn",
       e.reference_range as "referenceRange", e.flag, e.page,
       (select count(*)::int from document_sources z where z.document_id = e.document_id) as "sourceCount",
       -- 覆盖该页的原件引用恰有一条时才给来源（聚合写法：多份原件覆盖同一页不会让标量子查询报错，而是得到 null）
       (select case count(*) when 1 then (array_agg(x.source_file_id))[1] end from document_sources x where x.document_id = e.document_id and e.page between x.page_from and x.page_to) as "sourceFileId",
       ${FOLLOW_ID_SQL('e', { account: 5, patient: 2 })} as "followId"
     from eligible e
     order by case e.observed_on->>'precision' when 'day' then e.observed_on->>'value' when 'month' then e.observed_on->>'value' || '-01' when 'year' then e.observed_on->>'value' || '-01-01' end desc nulls last,
       e.id desc
     limit 1001`,
    [familyId, patientId, name, unit, accountId],
  );
  const first = r.rows[0] as (Record<string, unknown> & { followId: string | null }) | undefined;
  const rows = r.rows.map((x: Record<string, unknown>) => ({
    observationId: x.observationId as string,
    documentId: x.documentId as string,
    title: x.title as string,
    value: x.value as string,
    observedOn: (x.observedOn as PartialDate | null) ?? null,
    referenceRange: (x.referenceRange as string | null) ?? null,
    flag: (x.flag as Flag | null) ?? null,
    page: Number(x.page),
    sourceCount: Number(x.sourceCount),
    sourceFileId: (x.sourceFileId as string | null) ?? null,
  }));
  return { exists: rows.length > 0, rows, followId: first?.followId ?? null };
}

/** 某分组的最近一次日精度结果（新建关注项的响应用）。 */
export async function latestOfGroup(client: Queryable, familyId: string, patientId: string, name: string, unit: string | null): Promise<IndicatorLatest | null> {
  const r = await client.query(
    `with eligible as (${ELIGIBLE_SQL})
     select ${LATEST_SQL('g')} as latest from (select $3::text as name, $4::text as unit) as g`,
    [familyId, patientId, name, unit],
  );
  return (r.rows[0]?.latest as IndicatorLatest | null) ?? null;
}

/** 患者名下是否有这个分组：byName = 项目名存在；exact = 项目名 + 单位（含无单位）恰好存在。 */
export async function groupPresence(client: Queryable, familyId: string, patientId: string, name: string, unit: string | null): Promise<{ byName: boolean; exact: boolean }> {
  const r = await client.query(
    `with eligible as (${ELIGIBLE_SQL})
     select exists (select 1 from eligible where name = $3) as "byName",
            exists (select 1 from eligible where name = $3 and unit is not distinct from $4::text) as "exact"`,
    [familyId, patientId, name, unit],
  );
  return { byName: Boolean(r.rows[0].byName), exact: Boolean(r.rows[0].exact) };
}

/** 当前账号在某患者名下的全部关注项（按关注先后）。 */
export async function listFollows(client: Queryable, familyId: string, accountId: string, patientId: string): Promise<FollowRow[]> {
  const r = await client.query(
    `with eligible as (${ELIGIBLE_SQL})
     select f.id, f.family_id as "familyId", f.patient_id as "patientId", f.name, f.unit, f.created_at as "createdAt", ${LATEST_SQL('f')} as latest
     from indicator_follows f
     where f.family_id = $1 and f.account_id = $3 and f.patient_id = $2::uuid
     order by f.created_at, f.id`,
    [familyId, patientId, accountId],
  );
  return r.rows.map((x: { id: string; familyId: string; patientId: string; name: string; unit: string | null; createdAt: Date; latest: IndicatorLatest | null }) => ({
    ...x,
    unit: x.unit ?? null,
    latest: x.latest ?? null,
  }));
}

/** 每患者每账号的关注上限（DEC-026 的工程选择）。 */
export const MAX_FOLLOWS_PER_PATIENT = 50;

export type InsertFollow = { type: 'created'; row: FollowRow } | { type: 'duplicate' } | { type: 'limit' };

/**
 * 新建关注项。先取 (账号, 患者) 粒度的事务级咨询锁，让并发的第 50/51 个请求串行化，上限检查不会被并发请求绕过。
 * duplicate：该账号已关注同一分组（不写入）。
 */
export async function insertFollow(client: Queryable, input: { familyId: string; accountId: string; patientId: string; name: string; unit: string | null }): Promise<InsertFollow> {
  await client.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [`follow:${input.accountId}:${input.patientId}`]);
  const n = await client.query(`select count(*)::int as n from indicator_follows where account_id = $1 and patient_id = $2`, [input.accountId, input.patientId]);
  if (Number(n.rows[0].n) >= MAX_FOLLOWS_PER_PATIENT) return { type: 'limit' };
  const r = await client.query(
    `insert into indicator_follows (family_id, account_id, patient_id, name, unit) values ($1, $2, $3, $4, $5)
     on conflict (account_id, patient_id, name, coalesce(unit, '')) do nothing
     returning id, family_id as "familyId", patient_id as "patientId", name, unit, created_at as "createdAt"`,
    [input.familyId, input.accountId, input.patientId, input.name, input.unit],
  );
  const x = r.rows[0] as (Omit<FollowRow, 'latest'> | undefined);
  return x ? { type: 'created', row: { ...x, unit: x.unit ?? null, latest: null } } : { type: 'duplicate' };
}

/**
 * 取消关注（调用方已核验资格与患者可见性）：只删除当前账号名下、属于该患者的关注项。
 * 返回被删除的 id；不存在（或属于其他账号）时为 null。不校验分组是否仍有结果。
 */
export async function deleteFollow(client: Queryable, input: { familyId: string; accountId: string; patientId: string; followId: string }): Promise<string | null> {
  const r = await client.query(
    `delete from indicator_follows where id = $1 and family_id = $2 and account_id = $3 and patient_id = $4 returning id`,
    [input.followId, input.familyId, input.accountId, input.patientId],
  );
  return (r.rows[0]?.id as string | undefined) ?? null;
}
