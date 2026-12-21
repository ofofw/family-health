// SLC-007 成员管理（仅管理员）：列表、添加、移除、重置密码。
// 每步的顺序：鉴权 401（app.ts onRequest）→ 400 → 家庭资格 404 → 管理员 403 FORBIDDEN → 幂等键与字段 422 → 409 → 2xx。
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { ApiError, isUuid } from '../errors.js';
import { operation } from '../contract.js';
import { fingerprint } from '../fingerprint.js';
import { normalizePhone } from '../phones.js';
import { hashPassword } from '../passwords.js';
import { withTransaction } from '../db/tx.js';
import { claimIdempotency, completeIdempotency, type IdemScope } from '../db/repository.js';
import {
  LOCK_FAMILY,
  activeRole,
  insertInvite,
  listMembersAndInvites,
  lockFor,
  memberByAccountId,
  memberByPhone,
  pendingInviteById,
  pendingInviteByPhone,
  registeredAccountByPhone,
  removeActiveMember,
  revokeInvite,
  toInvite,
  toMember,
  updatePassword,
  upsertActiveMember,
} from '../db/accounts.js';
import { revokeAllSessions } from '../auth.js';
import { sendCreated } from './shared.js';
import { fastifyPath, pathParams, validateIdempotentWrite, validateJsonBody } from './validate.js';

interface Deps {
  pool: Pool;
}

/** 有效成员与待注册项合计上限（MemberList.items 的 maxItems）。 */
export const MEMBER_LIMIT = 200;

/** 路径参数必须是 UUID，否则 404（与格式正确但不存在的家庭/成员不可区分）。 */
function uuidParams<K extends string>(req: FastifyRequest, ...keys: K[]): Record<K, string> {
  const p = pathParams(req, ...keys);
  for (const v of Object.values(p)) if (!isUuid(v)) throw ApiError.notFound();
  return p;
}

/** 当前账号须是该家庭的有效成员且是管理员：不是有效成员 → 404（非成员与不存在不可区分）；普通成员 → 403 FORBIDDEN。 */
async function requireAdmin(client: PoolClient, familyId: string, accountId: string): Promise<void> {
  const role = await activeRole(client, familyId, accountId);
  if (role === null) throw ApiError.notFound();
  if (role !== 'admin') throw ApiError.forbidden('FORBIDDEN');
}

/** 读取成员与待注册项并按契约组装 MemberList（调用方事务）。 */
async function memberList(client: PoolClient, familyId: string) {
  const listed = await listMembersAndInvites(client, familyId);
  return { items: [...listed.members.map(toMember), ...listed.invites.map(toInvite)] };
}

export function registerMemberRoutes(app: FastifyInstance, deps: Deps): void {
  app.get(fastifyPath(operation('listMembers').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId } = uuidParams(req, 'familyId');
    const body = await withTransaction(deps.pool, async client => {
      await requireAdmin(client, familyId, accountId);
      return memberList(client, familyId);
    });
    return reply.status(200).send(body);
  });

  app.post(fastifyPath(operation('addMember').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId } = uuidParams(req, 'familyId');
    const result = await withTransaction(deps.pool, async client => {
      await requireAdmin(client, familyId, accountId);
      const { key, body } = validateIdempotentWrite('addMember', req);
      const phone = normalizePhone(String(body.phone));
      if (!phone) throw ApiError.validation([{ field: 'phone', reason: 'invalid' }]); // 契约 pattern 之外的显式校验
      const scope: IdemScope = { accountId, operation: 'addMember', familyId, key };
      const claim = await claimIdempotency(client, scope, fingerprint(body));
      if (claim.type === 'replay') return { replayed: true, status: claim.status, body: claim.body };
      // 与 createFamily 同一把咨询锁：下面的「合计是否达到上限」是先数再加，并发添加时必须串行化，否则计数 199 时两笔并发都能插入（IR13I-01）
      await lockFor(client, LOCK_FAMILY);
      // 已是有效成员、已在待注册名单、或合计达到上限：409 STATE_CONFLICT
      if (await memberByPhone(client, familyId, phone)) throw ApiError.stateConflict();
      if (await pendingInviteByPhone(client, familyId, phone)) throw ApiError.stateConflict();
      const current = await listMembersAndInvites(client, familyId);
      if (current.members.length + current.invites.length >= MEMBER_LIMIT) throw ApiError.stateConflict();
      // 已注册的账号（例如曾被移除）：直接恢复 member/active；未注册：进入待注册名单
      const account = await registeredAccountByPhone(client, phone);
      let created: unknown;
      if (account) {
        await upsertActiveMember(client, familyId, account.id);
        created = toMember((await memberByAccountId(client, familyId, account.id))!);
      } else {
        const invite = await insertInvite(client, { familyId, phone, createdBy: accountId });
        if (!invite) throw ApiError.stateConflict(); // 并发添加同一手机号
        created = toInvite(invite);
      }
      await completeIdempotency(client, scope, 201, created);
      return { replayed: false, status: 201, body: created };
    });
    return sendCreated(reply, result.replayed, result.status, result.body);
  });

  app.delete(fastifyPath(operation('removeMember').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, memberRef } = uuidParams(req, 'familyId', 'memberRef');
    const body = await withTransaction(deps.pool, async client => {
      await requireAdmin(client, familyId, accountId);
      const invite = await pendingInviteById(client, familyId, memberRef);
      if (invite) {
        await revokeInvite(client, invite.id);
      } else {
        const target = await memberByAccountId(client, familyId, memberRef);
        if (!target) throw ApiError.notFound(); // 目标不属于本家庭（与不存在不可区分）
        // 唯一的管理员不能移除自己（单家庭、单管理员：admin 即本人）→ 409 STATE_CONFLICT
        if (target.role === 'admin') throw ApiError.stateConflict();
        await removeActiveMember(client, familyId, memberRef);
      }
      return memberList(client, familyId);
    });
    return reply.status(200).send(body);
  });

  app.put(fastifyPath(operation('resetMemberPassword').path), async (req, reply) => {
    const { accountId } = req.identity;
    const { familyId, accountId: targetId } = uuidParams(req, 'familyId', 'accountId');
    // 第一段事务只做授权与校验（决定 404 / 403 / 422）；scrypt 在事务之外计算（DEC-034，不占着连接与锁）；
    // 第二段事务写入新哈希并撤销该成员全部会话，写前再确认目标仍是本家庭有效成员。
    const newPassword = String(await withTransaction(deps.pool, async client => {
      await requireAdmin(client, familyId, accountId);
      const target = await memberByAccountId(client, familyId, targetId);
      if (!target) throw ApiError.notFound(); // 目标不是本家庭当前有效成员
      const { newPassword } = validateJsonBody('resetMemberPassword', req);
      if (targetId === accountId) throw ApiError.validation([{ field: 'accountId', reason: 'invalid' }]); // 本人改密走 changePassword
      return newPassword;
    }));
    const passwordHash = await hashPassword(newPassword);
    const member = await withTransaction(deps.pool, async client => {
      const target = await memberByAccountId(client, familyId, targetId);
      if (!target) throw ApiError.notFound();
      await updatePassword(client, targetId, passwordHash, true);
      await revokeAllSessions(client, targetId); // 该成员此前的会话全部失效，与密码写入同一事务
      return target;
    });
    return reply.status(200).send(toMember(member));
  });
}
