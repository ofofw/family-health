// 不透明游标：HMAC-SHA-256 签名，绑定 accountId、familyId、pageSize、排序键，以及首屏过滤条件与快照上界（按操作而定）。
// 篡改、跨账号/家庭、页大小不一致、过期均由调用方映射为 422 cursor invalid；游标内不含业务数据。
import { createHmac, timingSafeEqual } from 'node:crypto';

/** v1：listPatients，排序键 (createdAt, id)。 */
export interface CursorPayloadV1 {
  v: 1;
  accountId: string;
  familyId: string;
  pageSize: number;
  /** 首屏确定的快照上界（ISO，毫秒精度），后续页不混入新建档案。 */
  upperBound: string;
  /** 最后一项的排序键 (createdAt, id)。 */
  last: { createdAt: string; id: string };
  /** 过期时间（epoch ms）。 */
  exp: number;
}

/** v2：listDocuments，额外绑定全部过滤条件；排序键为单个时间字段（在档 createdAt / 回收站 purgeAt）+ id。 */
export interface CursorPayloadV2 {
  v: 2;
  accountId: string;
  familyId: string;
  pageSize: number;
  /** 过滤条件的规范化摘要（sha256 十六进制）：status/patientId/unassigned/documentType/needsReview/includeDuplicates。 */
  filter: string;
  upperBound: string;
  /** 最后一项的排序键 (k=时间字段 ISO, id)。 */
  last: { k: string; id: string };
  exp: number;
}

/** v3：listIndicators，排序键 (name, unit)，额外绑定 patientId；不设快照上界（后续页实时生效，AC-611）。 */
export interface CursorPayloadV3 {
  v: 3;
  accountId: string;
  familyId: string;
  patientId: string;
  pageSize: number;
  /** 最后一项的排序键；unit 为 null 表示无单位分组。 */
  last: { name: string; unit: string | null };
  exp: number;
}

export type CursorPayload = CursorPayloadV1 | CursorPayloadV2 | CursorPayloadV3;

/** 工程选择：契约只要求"过期游标返回 422"，未规定时长。 */
export const CURSOR_TTL_MS = 24 * 60 * 60 * 1000;

const b64 = (buf: Buffer): string => buf.toString('base64url');

export function encodeCursor(secret: string, p: CursorPayload): string {
  const body = b64(Buffer.from(JSON.stringify(p), 'utf8'));
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`;
}

export function decodeCursor(secret: string, token: string): CursorPayload | null {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  // 严格 base64url：无填充编码的末字符有 2 个被丢弃的低位，非规范编码必须拒绝，避免同一游标存在多种拼写
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]+$/.test(sig)) return null;
  const given = Buffer.from(sig, 'base64url');
  if (given.toString('base64url') !== sig) return null;
  if (Buffer.from(body, 'base64url').toString('base64url') !== body) return null;
  const expected = createHmac('sha256', secret).update(body).digest();
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!isCursorPayload(p)) return null;
    return p;
  } catch {
    return null;
  }
}

function isCursorPayload(p: unknown): p is CursorPayload {
  if (typeof p !== 'object' || p === null) return false;
  const c = p as Record<string, unknown>;
  if (
    typeof c.accountId !== 'string' ||
    typeof c.familyId !== 'string' ||
    typeof c.pageSize !== 'number' ||
    !Number.isInteger(c.pageSize) ||
    typeof c.exp !== 'number' ||
    typeof c.last !== 'object' ||
    c.last === null
  ) {
    return false;
  }
  const last = c.last as Record<string, unknown>;
  if (c.v === 1) return typeof last.createdAt === 'string' && typeof last.id === 'string';
  if (c.v === 2) {
    return typeof c.filter === 'string' && /^[0-9a-f]{64}$/.test(c.filter) && typeof c.upperBound === 'string' && typeof last.k === 'string' && typeof last.id === 'string';
  }
  if (c.v === 3) {
    return (
      typeof c.patientId === 'string' &&
      typeof last.name === 'string' &&
      last.name.length >= 1 &&
      last.name.length <= 120 &&
      (last.unit === null || (typeof last.unit === 'string' && last.unit.length >= 1 && last.unit.length <= 40))
    );
  }
  return false;
}
