// 处理器共用的小工具：路径模板转换、查询串单值提取、幂等键头 + 请求体校验（聚合为一次 422）。
import type { FastifyRequest } from 'fastify';
import { ApiError, type Violation } from '../errors.js';
import { validateBody, validateParam, type OperationId } from '../contract.js';

/** OpenAPI 路径模板 `{id}` → Fastify 路径 `:id`。 */
export const fastifyPath = (openapiPath: string): string => openapiPath.replace(/\{([^/}]+)\}/g, ':$1');

/** 查询串/路径参数只接受单值；重复参数被解析为数组，一律视为无效。 */
export const single = (raw: unknown): string | undefined => (typeof raw === 'string' ? raw : undefined);

export function pathParams<K extends string>(req: FastifyRequest, ...keys: K[]): Record<K, string> {
  const p = req.params as Record<string, unknown>;
  return Object.fromEntries(keys.map(k => [k, single(p[k]) ?? ''])) as Record<K, string>;
}

/** 幂等键头 + 请求体校验，聚合为一次 422。未知字段由 additionalProperties:false 拒绝。 */
export function validateIdempotentWrite(op: OperationId, req: FastifyRequest): { key: string; body: Record<string, unknown> } {
  // 空请求体（Content-Type 为 JSON 却无内容）无法解析为 JSON → 400，与语法错误同等对待
  if (req.body === undefined) throw ApiError.badRequest();
  const violations: Violation[] = [];
  const raw = req.headers['idempotency-key'];
  if (raw === undefined) violations.push({ field: 'Idempotency-Key', reason: 'required' });
  else if (Array.isArray(raw)) violations.push({ field: 'Idempotency-Key', reason: 'invalid' });
  else violations.push(...validateParam(op, 'header', 'Idempotency-Key', raw));
  violations.push(...validateBody(op, req.body));
  if (violations.length) throw ApiError.validation(violations);
  return { key: raw as string, body: req.body as Record<string, unknown> };
}

/**
 * 无请求体的幂等操作（requestRecognition）：校验幂等键头；契约规定"请求体为空"，所以只接受无请求体或空对象 `{}`，
 * 其余内容按未知字段 / 无效请求体拒绝（422），与其它操作的字段校验同一位序。
 */
export function validateIdempotentAction(op: OperationId, req: FastifyRequest): string {
  const violations: Violation[] = [];
  const raw = req.headers['idempotency-key'];
  if (raw === undefined) violations.push({ field: 'Idempotency-Key', reason: 'required' });
  else if (Array.isArray(raw)) violations.push({ field: 'Idempotency-Key', reason: 'invalid' });
  else violations.push(...validateParam(op, 'header', 'Idempotency-Key', raw));
  const body = req.body;
  if (body !== undefined && body !== null) {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) violations.push({ field: 'body', reason: 'invalid' });
    else for (const k of Object.keys(body).slice(0, 20)) violations.push({ field: k, reason: 'unknown_field' });
  }
  if (violations.length) throw ApiError.validation(violations);
  return raw as string;
}

/** 只校验请求体（无幂等键的操作）；空请求体按 400。 */
export function validateJsonBody(op: OperationId, req: FastifyRequest): Record<string, unknown> {
  if (req.body === undefined) throw ApiError.badRequest();
  const violations = validateBody(op, req.body);
  if (violations.length) throw ApiError.validation(violations);
  return req.body as Record<string, unknown>;
}
