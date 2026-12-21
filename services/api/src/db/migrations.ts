// 手写 SQL 迁移（DEC-010：不用 ORM）。每个迁移在独立事务中应用，schema_migrations 记录版本。
import type { PoolClient } from 'pg';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'slc001-family-patient',
    sql: `
      -- 账号 = 登录身份。由认证适配器输出 id；首个请求时按需建行。
      create table accounts (
        id uuid primary key,
        created_at timestamptz(3) not null default now()
      );
      create table families (
        id uuid primary key default gen_random_uuid(),
        display_name text not null,
        version integer not null default 1,
        created_at timestamptz(3) not null default now()
      );
      -- 资格 = 家庭内授权。status: active | removed；removed 后不得再授权（线性化边界）。
      create table memberships (
        family_id uuid not null references families(id),
        account_id uuid not null references accounts(id),
        role text not null check (role in ('admin', 'member')),
        status text not null check (status in ('active', 'removed')),
        version integer not null default 1,
        created_at timestamptz(3) not null default now(),
        primary key (family_id, account_id)
      );
      -- 患者 = 档案，必属一个家庭，不跨家庭迁移，与账号无关联。
      create table patients (
        id uuid primary key default gen_random_uuid(),
        family_id uuid not null references families(id),
        display_name text not null,
        birth_date date,
        version integer not null default 1,
        created_at timestamptz(3) not null default now()
      );
      create index patients_family_order on patients (family_id, created_at, id);
      -- 幂等键：作用域 accountId + operationId + familyId（createFamily 用全零 UUID 占位）+ key。
      -- 与业务写入同事务提交，因此只会以 completed 状态可见；in_progress 仅在事务内存在。
      create table idempotency_keys (
        account_id uuid not null,
        operation text not null,
        family_id uuid not null,
        key text not null,
        payload_fingerprint text not null,
        status text not null check (status in ('in_progress', 'completed')),
        response_status integer,
        response_body jsonb,
        created_at timestamptz(3) not null default now(),
        primary key (account_id, operation, family_id, key)
      );
    `,
  },
  {
    version: 2,
    name: 'slc002-intake-documents',
    sql: `
      -- 幂等键墓碑：资料清除后键记录只保留键与请求指纹，不再保留响应载荷（x-idempotency.deletion）。
      alter table idempotency_keys drop constraint idempotency_keys_status_check;
      alter table idempotency_keys add constraint idempotency_keys_status_check
        check (status in ('in_progress', 'completed', 'tombstone'));
      -- 键 → 所创建资源的链接：清除资源时据此定位需要墓碑化/清除的键。
      create table resource_idempotency (
        account_id uuid not null,
        operation text not null,
        family_id uuid not null,
        key text not null,
        resource_type text not null check (resource_type in ('document', 'upload_session')),
        resource_id uuid not null,
        primary key (account_id, operation, family_id, key),
        foreign key (account_id, operation, family_id, key)
          references idempotency_keys(account_id, operation, family_id, key) on delete cascade
      );
      create index resource_idempotency_resource on resource_idempotency (resource_type, resource_id);

      -- 上传会话：一次逻辑上传的声明与状态，只对创建它的家庭可见。状态机：
      -- pending→uploading→verifying→saved；failed 可重试；cancelled 终止；到期未完成 expired。
      create table upload_sessions (
        id uuid primary key default gen_random_uuid(),
        family_id uuid not null references families(id),
        created_by uuid not null references accounts(id),
        file_name text not null check (char_length(file_name) between 1 and 255),
        media_type text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
        declared_size bigint not null check (declared_size > 0 and declared_size <= 52428800),
        declared_sha256 text not null check (declared_sha256 ~ '^[0-9a-f]{64}$'),
        status text not null default 'pending' check (status in ('pending', 'uploading', 'verifying', 'saved', 'failed', 'cancelled', 'expired')),
        failure_reason text check (failure_reason in ('size_mismatch', 'sha256_mismatch', 'undecodable', 'too_many_pages', 'media_type_mismatch', 'storage_unavailable')),
        preset_patient_id uuid references patients(id),
        preset_document_date jsonb,
        preset_document_type text check (preset_document_type in ('lab_report', 'imaging_report', 'health_check_report', 'outpatient_record', 'discharge_summary', 'prescription', 'other')),
        document_id uuid,
        version integer not null default 1,
        created_at timestamptz(3) not null default now(),
        updated_at timestamptz(3) not null default now(),
        expires_at timestamptz(3) not null,
        check (failure_reason is null or status = 'failed'),
        check (document_id is null or status = 'saved')
      );
      create index upload_sessions_expiry on upload_sessions (expires_at);
      create index upload_sessions_family on upload_sessions (family_id, created_at);

      -- 原件元数据。字节本身只经存储端口落盘（按 sha256 寻址、不可变），不进数据库（DEC-013）。
      -- 同 sha256 的多份资料各有一行、共享同一存储对象。
      create table source_files (
        id uuid primary key default gen_random_uuid(),
        sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
        media_type text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
        size_bytes bigint not null check (size_bytes > 0),
        page_count integer not null check (page_count > 0),
        width integer check (width is null or width > 0),
        height integer check (height is null or height > 0),
        file_name text not null check (char_length(file_name) between 1 and 255),
        storage_key text not null,
        created_at timestamptz(3) not null default now()
      );
      create index source_files_sha on source_files (sha256);

      -- 资料：家庭共同可见；软删除 30 天后清除（DEC-017）。
      -- 四个可人工字段（patient/date/type/institution）各有一组 value/candidate/status/confirmed_by/confirmed_at；
      -- 候选只由识别写入（TASK-004），本切片只建模。
      create table documents (
        id uuid primary key default gen_random_uuid(),
        family_id uuid not null references families(id),
        title text not null check (char_length(title) between 1 and 200),
        status text not null check (status in ('active', 'deleted')),
        recognition_status text not null default 'never' check (recognition_status in ('never', 'queued', 'processing', 'complete', 'partial', 'failed')),
        patient_value uuid references patients(id),
        patient_candidate jsonb,
        patient_status text not null check (patient_status in ('pending', 'confirmed', 'dismissed')),
        patient_confirmed_by uuid references accounts(id),
        patient_confirmed_at timestamptz(3),
        date_value jsonb,
        date_candidate jsonb,
        date_status text not null check (date_status in ('pending', 'confirmed', 'dismissed')),
        date_confirmed_by uuid references accounts(id),
        date_confirmed_at timestamptz(3),
        type_value text check (type_value in ('lab_report', 'imaging_report', 'health_check_report', 'outpatient_record', 'discharge_summary', 'prescription', 'other')),
        type_candidate jsonb,
        type_status text not null check (type_status in ('pending', 'confirmed', 'dismissed')),
        type_confirmed_by uuid references accounts(id),
        type_confirmed_at timestamptz(3),
        institution_value text check (institution_value is null or char_length(institution_value) between 1 and 120),
        institution_candidate jsonb,
        institution_status text not null check (institution_status in ('pending', 'confirmed', 'dismissed')),
        institution_confirmed_by uuid references accounts(id),
        institution_confirmed_at timestamptz(3),
        duplicate_of_document_id uuid references documents(id) on delete set null,
        deleted_at timestamptz(3),
        deleted_by uuid references accounts(id),
        purge_at timestamptz(3),
        restored_at timestamptz(3),
        restored_by uuid references accounts(id),
        version integer not null default 1,
        created_by uuid not null references accounts(id),
        created_at timestamptz(3) not null default now(),
        updated_by uuid not null references accounts(id),
        updated_at timestamptz(3) not null default now(),
        check (patient_status <> 'confirmed' or patient_value is not null),
        check (date_status <> 'confirmed' or date_value is not null),
        check (type_status <> 'confirmed' or type_value is not null),
        check (institution_status <> 'confirmed' or institution_value is not null),
        check (status <> 'deleted' or (deleted_at is not null and deleted_by is not null and purge_at is not null)),
        check (status = 'deleted' or (deleted_at is null and deleted_by is null and purge_at is null))
      );
      create index documents_family_order on documents (family_id, status, created_at desc, id desc);
      create index documents_purge_order on documents (family_id, status, purge_at, id);
      create index documents_purge_due on documents (purge_at) where status = 'deleted';
      create index documents_family_patient on documents (family_id, patient_value);

      -- 资料 ↔ 原件：首版整份引用（pageFrom=1, pageTo=pageCount）；按页拆分预留给 SLC-004。
      create table document_sources (
        document_id uuid not null references documents(id) on delete cascade,
        source_file_id uuid not null references source_files(id),
        upload_session_id uuid references upload_sessions(id) on delete set null,
        page_from integer not null check (page_from >= 1),
        page_to integer not null check (page_to >= page_from),
        primary key (document_id, source_file_id)
      );
      create index document_sources_source on document_sources (source_file_id);
      alter table upload_sessions add constraint upload_sessions_document_fk
        foreign key (document_id) references documents(id) on delete set null;
    `,
  },
  {
    version: 3,
    name: 'slc002-recognition-review',
    sql: `
      -- 识别任务：为资料的某一版本发起（document_version = 发起时的资料版本）。同资料同版本同时最多一个 queued/processing 任务，
      -- 由处理器在资料行锁内判定；执行器在 API 进程内运行，资料清除时任务级联清除。
      create table recognition_tasks (
        id uuid primary key default gen_random_uuid(),
        family_id uuid not null references families(id),
        document_id uuid not null references documents(id) on delete cascade,
        document_version integer not null check (document_version >= 1),
        status text not null default 'queued' check (status in ('queued', 'processing', 'complete', 'partial', 'failed')),
        failure_reason text check (failure_reason in ('recognition_unavailable', 'source_unreadable', 'document_deleted')),
        requested_by uuid not null references accounts(id),
        requested_at timestamptz(3) not null default now(),
        started_at timestamptz(3),
        completed_at timestamptz(3),
        check (failure_reason is null or status = 'failed'),
        check (status not in ('complete', 'partial', 'failed') or completed_at is not null),
        check (status <> 'queued' or started_at is null)
      );
      create index recognition_tasks_document on recognition_tasks (document_id, requested_at, id);
      -- 同资料同版本最多一个进行中任务（处理器据此返回 409；索引兜底并发）
      create unique index recognition_tasks_active on recognition_tasks (document_id, document_version) where status in ('queued', 'processing');

      -- 观察值：识别候选（pending，只由任务写入）与人工确认/补录（confirmed）、驳回（dismissed，不再出现在任何结果集）。
      -- 版本独立于资料版本；原文数值按字符串保留；清除资料时级联清除。
      create table observations (
        id uuid primary key default gen_random_uuid(),
        family_id uuid not null references families(id),
        document_id uuid not null references documents(id) on delete cascade,
        task_id uuid references recognition_tasks(id) on delete set null,
        name text not null check (char_length(name) between 1 and 120),
        value text not null check (char_length(value) between 1 and 60),
        unit text check (unit is null or char_length(unit) between 1 and 40),
        reference_range text check (reference_range is null or char_length(reference_range) between 1 and 80),
        flag text check (flag is null or flag in ('normal', 'low', 'high', 'abnormal')),
        observed_on jsonb,
        page integer not null check (page >= 1),
        status text not null check (status in ('pending', 'confirmed', 'dismissed')),
        confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
        confirmed_by uuid references accounts(id),
        confirmed_at timestamptz(3),
        created_by uuid not null references accounts(id),
        updated_by uuid not null references accounts(id),
        version integer not null default 1,
        created_at timestamptz(3) not null default now(),
        updated_at timestamptz(3) not null default now(),
        check (status <> 'pending' or (task_id is not null and confidence is not null and confirmed_by is null)),
        check (status <> 'confirmed' or (confirmed_by is not null and confirmed_at is not null)),
        check (status <> 'dismissed' or (confirmed_by is null and confirmed_at is null))
      );
      create index observations_document on observations (document_id, page, created_at, id);
      create index observations_pending on observations (document_id) where status = 'pending';

      -- 重复关联：一条资料同一时刻最多参与一条关联（主资料与重复资料两侧都唯一）；撤销或任一方删除即删除行，
      -- documents.duplicate_of_document_id 是它的镜像（列表折叠依据）。
      create table duplicate_links (
        primary_document_id uuid not null references documents(id) on delete cascade,
        duplicate_document_id uuid primary key references documents(id) on delete cascade,
        confirmed_by uuid not null references accounts(id),
        confirmed_at timestamptz(3) not null default now(),
        primary_version integer not null,
        duplicate_version integer not null
      );
      create unique index duplicate_links_primary on duplicate_links (primary_document_id);
    `,
  },
  {
    version: 4,
    name: 'slc006-page-texts',
    sql: `
      -- 识别正文（SLC-006，INV-007）：资料的派生数据，只以搜索片段出现，不经任何操作原样返回。
      -- 同一次识别结果写回时整体替换该资料此前的正文；资料清除时级联清除，任务清除只解除引用。
      create table document_page_texts (
        document_id uuid not null,
        source_file_id uuid not null,
        task_id uuid references recognition_tasks(id) on delete set null,
        page integer not null check (page >= 1),
        text text not null,
        updated_at timestamptz(3) not null default now(),
        primary key (document_id, source_file_id, page),
        foreign key (document_id, source_file_id) references document_sources(document_id, source_file_id) on delete cascade
      );
    `,
  },
  {
    version: 5,
    name: 'slc006-indicator-follows',
    sql: `
      -- 关注项（SLC-006，DEC-026）：账号私有的快捷入口，按（账号、患者、项目名、单位）唯一；只存选择，不复制读数。
      create table indicator_follows (
        id uuid primary key default gen_random_uuid(),
        family_id uuid not null references families(id),
        account_id uuid not null references accounts(id),
        patient_id uuid not null references patients(id) on delete cascade,
        name text not null check (char_length(name) between 1 and 120),
        unit text check (unit is null or char_length(unit) between 1 and 40),
        created_at timestamptz(3) not null default now()
      );
      -- 唯一约束把 null 视为互不相等，无单位的分组改用表达式索引保证唯一
      create unique index indicator_follows_account_patient_group
        on indicator_follows (account_id, patient_id, name, coalesce(unit, ''));
      create index indicator_follows_patient on indicator_follows (patient_id);
      -- 幂等键可链接到关注项：取消关注时把键记录墓碑化（同键重放 404，不重建）
      alter table resource_idempotency drop constraint resource_idempotency_resource_type_check;
      alter table resource_idempotency add constraint resource_idempotency_resource_type_check
        check (resource_type in ('document', 'upload_session', 'indicator_follow'));
    `,
  },
  {
    version: 6,
    name: 'slc007-accounts-sessions-members',
    sql: `
      -- 账号（SLC-007，DEC-029/034/035）：只增列（手机号/称呼/密码哈希可空，须改密标记为非空带默认值 false），既有 accounts 行都是测试夹具账号，没有手机号与密码，不能登录。
      alter table accounts
        add column phone text,
        add column display_name text,
        add column password_hash text,
        add column must_change_password boolean not null default false;
      -- 手机号是账号的天然唯一键（注册不用幂等键）；部分唯一索引只约束已注册账号
      create unique index accounts_phone_key on accounts (phone) where phone is not null;
      -- 会话（DEC-034）：只存令牌的 SHA-256 摘要，不存明文；登出与改密/重置把它标记为撤销
      create table sessions (
        token_digest text primary key check (token_digest ~ '^[0-9a-f]{64}$'),
        account_id uuid not null references accounts(id),
        created_at timestamptz(3) not null default now(),
        revoked_at timestamptz(3)
      );
      create index sessions_account on sessions (account_id);
      -- 待注册名单（DEC-031）：管理员添加、尚未注册的手机号；注册成功时在同一事务里消耗并建立 member/active 资格
      create table member_invites (
        id uuid primary key default gen_random_uuid(),
        family_id uuid not null references families(id),
        phone text not null check (phone ~ '^1\\d{10}$'),
        status text not null check (status in ('pending', 'consumed', 'revoked')),
        created_by uuid not null references accounts(id),
        created_at timestamptz(3) not null default now(),
        consumed_at timestamptz(3)
      );
      -- 同一家庭同一手机号最多一条待注册项
      create unique index member_invites_pending on member_invites (family_id, phone) where status = 'pending';
    `,
  },
];

export async function migrate(client: PoolClient): Promise<number[]> {
  await client.query(`create table if not exists schema_migrations (
    version integer primary key, name text not null, applied_at timestamptz(3) not null default now())`);
  const applied: number[] = [];
  for (const m of MIGRATIONS) {
    await client.query('begin');
    try {
      const r = await client.query('insert into schema_migrations (version, name) values ($1, $2) on conflict do nothing', [m.version, m.name]);
      if (r.rowCount === 1) await client.query(m.sql);
      await client.query('commit');
      if (r.rowCount === 1) applied.push(m.version);
    } catch (e) {
      await client.query('rollback');
      throw e;
    }
  }
  return applied;
}
