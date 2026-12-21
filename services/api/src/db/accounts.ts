// 仓储层（SLC-007 账号、会话、待注册名单、成员）。调用方负责事务边界与授权顺序：
// 鉴权 401 → 须改密 403 → 400 → 家庭资格 404 → 管理员 403 → 422 → 409 → 2xx。
import type { Queryable } from './repository.js';

export interface AccountRow {
  id: string;
  phone: string | null;
  displayName: string | null;
  passwordHash: string | null;
  mustChangePassword: boolean;
  createdAt: Date;
}
export interface Account {
  id: string;
  phone: string;
  displayName: string;
  mustChangePassword: boolean;
  createdAt: string;
}
export interface MembershipRow {
  familyId: string;
  accountId: string;
  role: 'admin' | 'member';
  status: 'active' | 'removed';
  version: number;
}
export interface FamilyRow {
  id: string;
  displayName: string;
  version: number;
}
export interface InviteRow {
  id: string;
  familyId: string;
  phone: string;
  status: 'pending' | 'consumed' | 'revoked';
  createdBy: string;
  createdAt: Date;
}
export interface MemberRow {
  accountId: string;
  phone: string;
  displayName: string;
  role: 'admin' | 'member';
  status: 'active' | 'removed';
  version: number;
  joinedAt: Date;
}
/** 契约 Member：不含资格版本号（版本只在 Membership / currentMembership 里）。 */
export interface Member {
  accountId: string;
  phone: string;
  displayName: string;
  role: 'admin' | 'member';
  status: 'active';
  joinedAt: string;
}
export interface Invite {
  id: string;
  familyId: string;
  phone: string;
  status: 'pending' | 'consumed' | 'revoked';
  createdBy: string;
  createdAt: string;
}
export interface AccountState {
  account: Account;
  membership: MembershipRow | null;
  family: { id: string; displayName: string; version: number } | null;
  canCreateFamily: boolean;
}

/** 服务器级串行化：首个账号与单家庭的判定在事务锁下完成，并发请求恰好一个成功（AC-720）。 */
export const LOCK_REGISTER = 'slc007:register';
export const LOCK_FAMILY = 'slc007:family';
export const lockFor = (q: Queryable, name: string) => q.query(`select pg_advisory_xact_lock(hashtext($1))`, [name]);

const ACCOUNT_COLUMNS = `id, phone, display_name as "displayName", password_hash as "passwordHash",
  must_change_password as "mustChangePassword", created_at as "createdAt"`;
const INVITE_COLUMNS = `id, family_id as "familyId", phone, status, created_by as "createdBy", created_at as "createdAt"`;
const MEMBER_COLUMNS = `m.account_id as "accountId", a.phone, a.display_name as "displayName", m.role, m.status, m.version, m.created_at as "joinedAt"`;

export function toAccount(r: AccountRow): Account {
  if (r.phone === null || r.displayName === null) throw new Error(`账号 ${r.id} 没有手机号，不能作为登录账号输出`);
  return { id: r.id, phone: r.phone, displayName: r.displayName, mustChangePassword: r.mustChangePassword, createdAt: new Date(r.createdAt).toISOString() };
}
/** Member（契约）：有效成员；joinedAt 是当前这段有效资格的开始时间。 */
export const toMember = (r: MemberRow): Member => ({
  accountId: r.accountId, phone: r.phone, displayName: r.displayName, role: r.role, status: 'active', joinedAt: new Date(r.joinedAt).toISOString(),
});
export const toInvite = (r: InviteRow): Invite => ({
  id: r.id, familyId: r.familyId, phone: r.phone, status: r.status, createdBy: r.createdBy, createdAt: new Date(r.createdAt).toISOString(),
});

export async function getAccountById(q: Queryable, accountId: string): Promise<AccountRow | null> {
  return (await q.query(`select ${ACCOUNT_COLUMNS} from accounts where id = $1`, [accountId])).rows[0] ?? null;
}

export async function getAccountByPhone(q: Queryable, phone: string): Promise<AccountRow | null> {
  return (await q.query(`select ${ACCOUNT_COLUMNS} from accounts where phone = $1`, [phone])).rows[0] ?? null;
}

/** 是否已有注册过的账号（有手机号的）；夹具账号不算。 */
export async function hasRegisteredAccount(q: Queryable): Promise<boolean> {
  return ((await q.query(`select 1 from accounts where phone is not null limit 1`)).rowCount ?? 0) > 0;
}

export async function familyExists(q: Queryable): Promise<boolean> {
  return ((await q.query(`select 1 from families limit 1`)).rowCount ?? 0) > 0;
}

export async function familyById(q: Queryable, familyId: string): Promise<FamilyRow | null> {
  return (await q.query(`select id, display_name as "displayName", version from families where id = $1`, [familyId])).rows[0] ?? null;
}

/** 账号当前的有效资格（DEC-030：最多一份；夹具可能写入多份，取最近的一段）。 */
export async function activeMembership(q: Queryable, accountId: string): Promise<MembershipRow | null> {
  return (await q.query(
    `select family_id as "familyId", account_id as "accountId", role, status, version from memberships
     where account_id = $1 and status = 'active' order by created_at desc limit 1`,
    [accountId],
  )).rows[0] ?? null;
}

/** 账号在该家庭的有效资格角色；不是有效成员返回 null（成员与非成员不可区分，404）。 */
export async function activeRole(q: Queryable, familyId: string, accountId: string): Promise<'admin' | 'member' | null> {
  const r = await q.query(`select role from memberships where family_id = $1 and account_id = $2 and status = 'active'`, [familyId, accountId]);
  return (r.rows[0]?.role as 'admin' | 'member' | undefined) ?? null;
}

export async function accountState(q: Queryable, accountId: string): Promise<AccountState> {
  const account = await getAccountById(q, accountId);
  if (!account) throw new Error(`账号不存在：${accountId}`);
  const membership = await activeMembership(q, accountId);
  const family = membership ? await familyById(q, membership.familyId) : null;
  const canCreateFamily = !(await familyExists(q));
  return { account: toAccount(account), membership, family, canCreateFamily };
}

/** 插入注册账号；手机号已存在时返回 false（调用方按 403 REGISTRATION_CLOSED 处理）。 */
export async function insertRegisteredAccount(q: Queryable, input: { id: string; phone: string; displayName: string; passwordHash: string }): Promise<boolean> {
  const r = await q.query(
    `insert into accounts (id, phone, display_name, password_hash) values ($1, $2, $3, $4)
     on conflict (phone) where phone is not null do nothing returning id`,
    [input.id, input.phone, input.displayName, input.passwordHash],
  );
  return r.rowCount === 1;
}

/** 注册资格判定用：按手机号查任一家庭的待注册项（单家庭 DEC-030 下至多一个）。 */
export async function pendingInviteByPhoneAny(q: Queryable, phone: string): Promise<{ id: string; familyId: string } | null> {
  return (await q.query(
    `select id, family_id as "familyId" from member_invites where phone = $1 and status = 'pending' order by created_at asc limit 1`,
    [phone],
  )).rows[0] ?? null;
}

export async function pendingInviteByPhone(q: Queryable, familyId: string, phone: string): Promise<InviteRow | null> {
  return (await q.query(`select ${INVITE_COLUMNS} from member_invites where family_id = $1 and phone = $2 and status = 'pending'`, [familyId, phone])).rows[0] ?? null;
}

export async function pendingInviteById(q: Queryable, familyId: string, id: string): Promise<InviteRow | null> {
  return (await q.query(`select ${INVITE_COLUMNS} from member_invites where family_id = $1 and id = $2 and status = 'pending'`, [familyId, id])).rows[0] ?? null;
}

/** 新建待注册项；同一手机号已有待注册项时返回 null（调用方 409 STATE_CONFLICT）。 */
export async function insertInvite(q: Queryable, input: { familyId: string; phone: string; createdBy: string }): Promise<InviteRow | null> {
  const r = await q.query(
    `insert into member_invites (family_id, phone, status, created_by) values ($1, $2, 'pending', $3)
     on conflict (family_id, phone) where status = 'pending' do nothing returning ${INVITE_COLUMNS}`,
    [input.familyId, input.phone, input.createdBy],
  );
  return r.rows[0] ?? null;
}

/** 注册成功时消耗待注册项，返回其家庭；已不是待注册项返回 null。 */
export async function consumeInvite(q: Queryable, id: string): Promise<{ familyId: string } | null> {
  const r = await q.query(
    `update member_invites set status = 'consumed', consumed_at = now() where id = $1 and status = 'pending' returning family_id as "familyId"`,
    [id],
  );
  return r.rows[0] ?? null;
}

export async function revokeInvite(q: Queryable, id: string): Promise<void> {
  await q.query(`update member_invites set status = 'revoked' where id = $1 and status = 'pending'`, [id]);
}

/** 建立 member/active 资格；曾被他处移除的账号恢复资格，joinedAt 重新计时（当前这段有效资格的开始时间）。 */
export async function upsertActiveMember(q: Queryable, familyId: string, accountId: string): Promise<void> {
  await q.query(
    `insert into memberships (family_id, account_id, role, status) values ($1, $2, 'member', 'active')
     on conflict (family_id, account_id) do update
       set status = 'active', role = 'member', version = memberships.version + 1, created_at = now()`,
    [familyId, accountId],
  );
}

export async function removeActiveMember(q: Queryable, familyId: string, accountId: string): Promise<void> {
  await q.query(`update memberships set status = 'removed', version = version + 1 where family_id = $1 and account_id = $2 and status = 'active'`, [familyId, accountId]);
}

export async function updatePassword(q: Queryable, accountId: string, passwordHash: string, mustChangePassword: boolean): Promise<void> {
  await q.query(`update accounts set password_hash = $2, must_change_password = $3 where id = $1`, [accountId, passwordHash, mustChangePassword]);
}

/** 家庭的有效成员（有手机号的已注册账号）与待注册项。 */
export async function listMembersAndInvites(q: Queryable, familyId: string): Promise<{ members: MemberRow[]; invites: InviteRow[] }> {
  const members = (await q.query(
    `select ${MEMBER_COLUMNS} from memberships m join accounts a on a.id = m.account_id
     where m.family_id = $1 and m.status = 'active' and a.phone is not null
     order by m.created_at asc, m.account_id asc`, // 契约：按 joinedAt 升序，相同按 accountId
    [familyId],
  )).rows as MemberRow[];
  const invites = (await q.query(
    `select ${INVITE_COLUMNS} from member_invites where family_id = $1 and status = 'pending' order by created_at asc, id asc`,
    [familyId],
  )).rows as InviteRow[];
  return { members, invites };
}

export async function memberByAccountId(q: Queryable, familyId: string, accountId: string): Promise<MemberRow | null> {
  return (await q.query(
    `select ${MEMBER_COLUMNS} from memberships m join accounts a on a.id = m.account_id
     where m.family_id = $1 and m.account_id = $2 and m.status = 'active' and a.phone is not null`,
    [familyId, accountId],
  )).rows[0] ?? null;
}

/** 按手机号找本家庭的有效成员（添加成员时判定 409 用）。 */
export async function memberByPhone(q: Queryable, familyId: string, phone: string): Promise<MemberRow | null> {
  return (await q.query(
    `select ${MEMBER_COLUMNS} from memberships m join accounts a on a.id = m.account_id
     where m.family_id = $1 and a.phone = $2 and m.status = 'active'`,
    [familyId, phone],
  )).rows[0] ?? null;
}

/** 按手机号找已注册账号（添加成员时决定直接恢复资格还是新建待注册项）。 */
export async function registeredAccountByPhone(q: Queryable, phone: string): Promise<{ id: string } | null> {
  return (await q.query(`select id from accounts where phone = $1`, [phone])).rows[0] ?? null;
}
