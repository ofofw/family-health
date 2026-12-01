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
