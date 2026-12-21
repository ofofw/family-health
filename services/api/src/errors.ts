// 领域与错误类型。错误文案直接取自 openapi.json 契约示例，保持稳定通用，不回显业务数据。
export type ViolationReason = 'required' | 'invalid' | 'too_long' | 'out_of_range' | 'unknown_field';
export interface Violation {
  field: string;
  reason: ViolationReason;
}
export type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'IDEMPOTENCY_IN_PROGRESS'
  | 'SERVICE_UNAVAILABLE'
  | 'PAYLOAD_TOO_LARGE'
  | 'VERSION_CONFLICT'
  | 'STATE_CONFLICT'
  | 'FORBIDDEN'
  | 'REGISTRATION_CLOSED'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'RATE_LIMITED';

export const MESSAGES: Record<ErrorCode, string> = {
  BAD_REQUEST: '请求格式无效。',
  UNAUTHENTICATED: '请重新登录。',
  NOT_FOUND: '资源不可用。',
  VALIDATION_FAILED: '请检查提交的内容。',
  IDEMPOTENCY_CONFLICT: '该请求标识已用于其他内容。',
  IDEMPOTENCY_IN_PROGRESS: '请求仍在处理中，请稍后重试。',
  SERVICE_UNAVAILABLE: '服务暂时不可用，请稍后重试。',
  PAYLOAD_TOO_LARGE: '文件超过允许的大小。',
  VERSION_CONFLICT: '资料已被他人修改，请刷新后重试。',
  STATE_CONFLICT: '当前状态不允许该操作。',
  FORBIDDEN: '只有家庭管理员可以管理成员。',
  REGISTRATION_CLOSED: '这个手机号还不能注册，请联系管理员添加。',
  PASSWORD_CHANGE_REQUIRED: '请先修改密码。',
  RATE_LIMITED: '尝试次数过多，请稍后再试。',
};

/** VersionConflictDetail：资源、ID、请求版本与当前版本；不含其他数据。 */
export interface ConflictDetail {
  resource: 'document' | 'observation' | 'upload_session' | 'duplicate_link';
  id: string;
  expectedVersion: number;
  currentVersion: number;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly violations?: Violation[],
    readonly headers: Record<string, string> = {},
    readonly conflict?: ConflictDetail,
  ) {
    super(code);
  }
  static unauthenticated(): ApiError {
    return new ApiError(401, 'UNAUTHENTICATED', undefined, { 'WWW-Authenticate': 'Bearer' });
  }
  static notFound(): ApiError {
    return new ApiError(404, 'NOT_FOUND');
  }
  static badRequest(): ApiError {
    return new ApiError(400, 'BAD_REQUEST');
  }
  static validation(violations: Violation[]): ApiError {
    return new ApiError(422, 'VALIDATION_FAILED', violations.slice(0, 20));
  }
  static idempotencyConflict(): ApiError {
    return new ApiError(409, 'IDEMPOTENCY_CONFLICT');
  }
  static idempotencyInProgress(): ApiError {
    return new ApiError(409, 'IDEMPOTENCY_IN_PROGRESS', undefined, { 'Retry-After': '1' });
  }
  static unavailable(): ApiError {
    return new ApiError(503, 'SERVICE_UNAVAILABLE');
  }
  static payloadTooLarge(): ApiError {
    return new ApiError(413, 'PAYLOAD_TOO_LARGE', [{ field: 'content', reason: 'out_of_range' }]);
  }
  static versionConflict(detail: ConflictDetail): ApiError {
    return new ApiError(409, 'VERSION_CONFLICT', undefined, {}, detail);
  }
  static stateConflict(): ApiError {
    return new ApiError(409, 'STATE_CONFLICT');
  }
  /** 403 的三种拒绝（契约 Forbidden 响应）：不回显请求正文。 */
  static forbidden(code: 'FORBIDDEN' | 'REGISTRATION_CLOSED' | 'PASSWORD_CHANGE_REQUIRED'): ApiError {
    return new ApiError(403, code);
  }
  /** 429 + Retry-After（秒，向上取整，至少 1）。 */
  static rateLimited(retryAfterMs: number): ApiError {
    return new ApiError(429, 'RATE_LIMITED', undefined, { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterMs / 1000))) });
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
/** createFamily 没有目标家庭，幂等作用域用全零 UUID 占位，保证主键非空。 */
export const NIL_UUID = '00000000-0000-0000-0000-000000000000';
