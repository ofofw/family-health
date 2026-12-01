// 应用工厂：不监听端口，测试用 app.inject()。所有响应 Cache-Control: no-store。
import Fastify, { type FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { ApiError, MESSAGES, type ErrorCode, type Violation } from '../errors.js';
import { bearerToken, type AuthAdapter, type VerifiedIdentity } from '../auth.js';
import { registerRoutes } from './routes.js';

declare module 'fastify' {
  interface FastifyRequest {
    identity: VerifiedIdentity;
  }
}

export interface AppDeps {
  pool: Pool;
  auth: AuthAdapter;
  /** 游标签名密钥；长度不足拒绝启动，避免可猜测密钥。 */
  cursorSecret: string;
  logger?: boolean;
}

function errorBody(code: ErrorCode, requestId: string, violations?: Violation[]) {
  const body: { code: ErrorCode; message: string; requestId: string; violations?: Violation[] } = { code, message: MESSAGES[code], requestId };
  if (violations && violations.length) body.violations = violations;
  return body;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  if (!deps.cursorSecret || deps.cursorSecret.length < 32) throw new Error('cursorSecret 至少 32 字符');
  const app = Fastify({ genReqId: () => randomUUID(), logger: deps.logger ?? false, bodyLimit: 64 * 1024 });

  // 契约只有 400/401/404/409/422/503：缺失 Content-Type 或非 JSON 类型的请求体也按 JSON 解析，语法错误归 400。
  app.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => {
    try {
      done(null, JSON.parse(String(body)));
    } catch {
      const e = new Error('invalid json body') as Error & { code: string };
      e.code = 'FST_ERR_CTP_INVALID_JSON_BODY';
      done(e);
    }
  });

  // 鉴权在解析请求体之前完成：无效凭证一律 401，不触碰业务数据（INV-001、AC-002）。
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Request-Id', req.id);
    const token = bearerToken(req.headers.authorization);
    const identity = token === undefined ? null : await deps.auth.verify(token);
    if (!identity) throw ApiError.unauthenticated();
    req.identity = identity;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) {
      for (const [k, v] of Object.entries(err.headers)) reply.header(k, v);
      return reply.status(err.status).send(errorBody(err.code, req.id, err.violations));
    }
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.startsWith('FST_ERR_CTP')) {
      return reply.status(400).send(errorBody('BAD_REQUEST', req.id));
    }
    // 依赖/持久化故障或任何未预期错误：不向客户端输出细节，客户端保留同一幂等键重试（AC-012）。
    req.log.error({ err, requestId: req.id }, 'unhandled error');
    return reply.status(503).send(errorBody('SERVICE_UNAVAILABLE', req.id));
  });
  app.setNotFoundHandler((req, reply) => reply.status(404).send(errorBody('NOT_FOUND', req.id)));

  registerRoutes(app, { pool: deps.pool, cursorSecret: deps.cursorSecret });
  return app;
}
