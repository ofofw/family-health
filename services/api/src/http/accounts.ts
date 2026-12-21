// SLC-007 账号与会话的四个匿名/本人操作 + 修改密码。判定顺序：字段 422 → 限流 429 → 401/403；鉴权与须改密判定在 app.ts 的 onRequest 钩子里。
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { ApiError } from '../errors.js';
import { operation } from '../contract.js';
import { normalizePhone } from '../phones.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../passwords.js';
import type { RateLimiter } from '../ratelimit.js';
import { withTransaction } from '../db/tx.js';
import {
  LOCK_REGISTER,
  accountState,
  consumeInvite,
  getAccountById,
  getAccountByPhone,
  hasRegisteredAccount,
  insertRegisteredAccount,
  lockFor,
  pendingInviteByPhoneAny,
  upsertActiveMember,
  updatePassword,
  type AccountState,
} from '../db/accounts.js';
import { issueSession, revokeAllSessions, revokeSession } from '../auth.js';
import { fastifyPath, validateJsonBody } from './validate.js';

interface Deps {
  pool: Pool;
  limiter: RateLimiter;
}

const sessionInfo = (state: AccountState, sessionToken: string) => ({
  account: state.account,
  sessionToken,
  membership: state.membership,
  family: state.family,
  canCreateFamily: state.canCreateFamily,
});

/** 注册被拒：在事务里抛出以回滚此前的写入（例如待注册项在判定与消耗之间被撤销时，账号行不得留下），由路由层映射为 403 并计入限流。 */
class RegistrationRejected extends Error {}

/** 归一化手机号；不合法 → 422 phone invalid（在限流与任何账号查询之前，不让无效输入消耗限流额度）。 */
function normalizedPhone(body: Record<string, unknown>): string {
  const phone = normalizePhone(String(body.phone));
  if (!phone) throw ApiError.validation([{ field: 'phone', reason: 'invalid' }]);
  return phone;
}

export async function accountRoutes(app: FastifyInstance, deps: Deps): Promise<void> {
  app.post(fastifyPath(operation('registerAccount').path), async (req, reply) => {
    const body = validateJsonBody('registerAccount', req);
    const phone = normalizedPhone(body);
    const ip = req.ip;
    const wait = deps.limiter.limited(phone, ip);
    if (wait !== null) throw ApiError.rateLimited(wait);
    // 哈希计算放在事务之外，事务里只做判定与写入
    const passwordHash = await hashPassword(String(body.password));
    let result: { state: AccountState; sessionToken: string };
    try {
      result = await withTransaction(deps.pool, async client => {
        // 「首个账号」与单家庭的判定都在同一把事务级锁下完成，并发注册恰好一个成为首个账号（AC-720）
        await lockFor(client, LOCK_REGISTER);
        const first = !(await hasRegisteredAccount(client));
        const invite = first ? null : await pendingInviteByPhoneAny(client, phone);
        if (!first && !invite) throw new RegistrationRejected();
        const accountId = randomUUID();
        if (!(await insertRegisteredAccount(client, { id: accountId, phone, displayName: String(body.displayName), passwordHash }))) throw new RegistrationRejected();
        // 待注册名单里的手机号：注册与建立 member/active 资格、消耗待注册项在同一事务（AC-706）
        if (invite) {
          const consumed = await consumeInvite(client, invite.id);
          if (!consumed) throw new RegistrationRejected(); // 待注册项刚被撤销：整个事务回滚，不留账号行
          await upsertActiveMember(client, consumed.familyId, accountId);
        }
        const sessionToken = await issueSession(client, accountId);
        return { state: await accountState(client, accountId), sessionToken };
      });
    } catch (e) {
      if (!(e instanceof RegistrationRejected)) throw e;
      // 已注册与未被添加同为 403 REGISTRATION_CLOSED；被拒的尝试计入限流
      deps.limiter.record(phone, ip);
      throw ApiError.forbidden('REGISTRATION_CLOSED');
    }
    return reply.status(201).send(sessionInfo(result.state, result.sessionToken));
  });

  app.post(fastifyPath(operation('login').path), async (req, reply) => {
    const body = validateJsonBody('login', req);
    const phone = normalizedPhone(body);
    const ip = req.ip;
    const wait = deps.limiter.limited(phone, ip);
    if (wait !== null) throw ApiError.rateLimited(wait);
    const account = await getAccountByPhone(deps.pool, phone);
    // 手机号不存在时也做一次等量的 scrypt：响应体（除 requestId）与耗时都不可区分（AC-721）
    const password = String(body.password);
    const ok = account?.passwordHash ? await verifyPassword(account.passwordHash, password) : await verifyPassword(DUMMY_HASH, password);
    if (!account || !ok) {
      deps.limiter.record(phone, ip);
      throw ApiError.unauthenticated();
    }
    const sessionToken = await issueSession(deps.pool, account.id);
    return reply.status(200).send(sessionInfo(await accountState(deps.pool, account.id), sessionToken));
  });

  app.delete(fastifyPath(operation('logout').path), async (req, reply) => {
    // 只撤销发出本请求的会话；其他设备的会话不受影响（INV-016）
    await revokeSession(deps.pool, req.identity.tokenDigest);
    return reply.status(200).send({ ok: true });
  });

  app.get(fastifyPath(operation('getCurrentAccount').path), async (req, reply) => {
    return reply.status(200).send(await accountState(deps.pool, req.identity.accountId));
  });

  app.put(fastifyPath(operation('changePassword').path), async (req, reply) => {
    const body = validateJsonBody('changePassword', req);
    const { accountId } = req.identity;
    const account = await getAccountById(deps.pool, accountId);
    if (!account) throw ApiError.unauthenticated();
    const currentOk = account.passwordHash ? await verifyPassword(account.passwordHash, String(body.currentPassword)) : false;
    if (!currentOk) throw ApiError.validation([{ field: 'currentPassword', reason: 'invalid' }]); // 密码与会话都不变
    const passwordHash = await hashPassword(String(body.newPassword));
    const result = await withTransaction(deps.pool, async client => {
      await updatePassword(client, accountId, passwordHash, false);
      await revokeAllSessions(client, accountId); // 包括本请求所用的会话
      const sessionToken = await issueSession(client, accountId);
      return { state: await accountState(client, accountId), sessionToken };
    });
    return reply.status(200).send(sessionInfo(result.state, result.sessionToken));
  });
}
