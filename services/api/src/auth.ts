// 会话（SLC-007，DEC-034）：令牌是 32 字节密码学随机数的 base64url（43 字符），服务端只保存其 SHA-256 摘要。
// 会话存于数据库（sessions 表），API 进程重启不丢；登出撤销当前会话，修改或重置密码撤销该账号全部会话。
import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { Queryable } from './db/repository.js';

export interface VerifiedIdentity {
  accountId: string;
  /** 所用令牌的摘要；登出时按它撤销当前会话。 */
  tokenDigest: string;
  /** 账号被重置过密码：除 getCurrentAccount、changePassword、logout 外一律 403 PASSWORD_CHANGE_REQUIRED。 */
  mustChangePassword: boolean;
}

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const tokenDigest = (token: string): string => createHash('sha256').update(token).digest('hex');
export const newToken = (): string => randomBytes(32).toString('base64url');

/** 严格解析 "Bearer <token>"；缺失、格式错误或重复的 Authorization 头一律视为无凭证。 */
export function bearerToken(header: unknown): string | undefined {
  if (typeof header !== 'string') return undefined;
  const m = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/.exec(header);
  return m ? m[1]! : undefined;
}

export class SessionStore {
  constructor(private readonly pool: Pool) {}

  /** 返回 null 表示令牌缺失、不存在或已撤销 → 401。 */
  async verify(token: string): Promise<VerifiedIdentity | null> {
    const digest = tokenDigest(token);
    const { rows } = await this.pool.query(
      `select s.account_id, a.must_change_password from sessions s join accounts a on a.id = s.account_id
       where s.token_digest = $1 and s.revoked_at is null`,
      [digest],
    );
    const row = rows[0];
    if (!row) return null;
    return { accountId: row.account_id as string, tokenDigest: digest, mustChangePassword: row.must_change_password === true };
  }
}

/** 在调用方事务内签发新会话，返回明文令牌（只在本次响应里出现）。 */
export async function issueSession(q: Queryable, accountId: string): Promise<string> {
  const token = newToken();
  await q.query(`insert into sessions (token_digest, account_id) values ($1, $2)`, [tokenDigest(token), accountId]);
  return token;
}

export async function revokeSession(q: Queryable, digest: string): Promise<void> {
  await q.query(`update sessions set revoked_at = now() where token_digest = $1 and revoked_at is null`, [digest]);
}

export async function revokeAllSessions(q: Queryable, accountId: string): Promise<void> {
  await q.query(`update sessions set revoked_at = now() where account_id = $1 and revoked_at is null`, [accountId]);
}
