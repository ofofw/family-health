// 应用工厂：不监听端口，测试用 app.inject()。所有响应 Cache-Control: no-store。
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { ApiError, MESSAGES, type ErrorCode, type Violation, type ConflictDetail } from '../errors.js';
import { bearerToken, type AuthAdapter, type VerifiedIdentity } from '../auth.js';
import { registerRoutes } from './routes.js';
import { documentRoutes } from './documents.js';
import { reviewRoutes } from './review.js';
import { indicatorRoutes } from './indicators.js';
import type { StoragePort } from '../storage/port.js';
import { DeterministicStandIn } from '../recognition/standin.js';
import { RecognitionExecutor } from '../recognition/executor.js';
import type { DuplicateDetector, RecognitionPort } from '../recognition/port.js';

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
  /** 原件存储端口（DEC-013）。 */
  storage: StoragePort;
  /** 识别端口（DEC-012）；缺省为确定性替身。 */
  recognition?: RecognitionPort;
  /** 重复内容检测；缺省由替身的内容指纹给出。 */
  duplicateDetector?: DuplicateDetector;
  logger?: boolean;
}

function errorBody(code: ErrorCode, requestId: string, violations?: Violation[], conflict?: ConflictDetail) {
  const body: { code: ErrorCode; message: string; requestId: string; violations?: Violation[]; conflict?: ConflictDetail } = {
    code,
    // 观察值的版本独立于资料版本：文案指明资源，客户端据此决定刷新哪一份
    message: code === 'VERSION_CONFLICT' && conflict?.resource === 'observation' ? '观察值已被他人修改，请刷新后重试。' : MESSAGES[code],
    requestId,
  };
  if (violations && violations.length) body.violations = violations;
  // conflict 只随 VERSION_CONFLICT 返回（契约 Error.conflict）
  if (conflict && code === 'VERSION_CONFLICT') body.conflict = conflict;
  return body;
}

/** 鉴权与契约必备响应头（Cache-Control、X-Request-Id）。鉴权先于一切校验：无效凭证一律 401，不触碰业务数据（INV-001、AC-002）。 */
async function authenticate(deps: AppDeps, req: FastifyRequest, reply: FastifyReply): Promise<void> {
  reply.header('Cache-Control', 'no-store').header('X-Request-Id', req.id);
  const token = bearerToken(req.headers.authorization);
  const identity = token === undefined ? null : await deps.auth.verify(token);
  if (!identity) throw ApiError.unauthenticated();
  req.identity = identity;
}

/**
 * 路由层错误（畸形 URL 的 FST_ERR_BAD_URL、路径参数超长的 FST_ERR_PARAM_TOO_LONG）发生在任何钩子之前，
 * Fastify 默认回原生 400：缺契约必备头、也不是 Error 形状。处理顺序不变——仍先鉴权（401），再按语法错误归 400。
 */
async function onFrameworkError(deps: AppDeps, err: Error, req: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    await authenticate(deps, req, reply);
  } catch (e) {
    if (e instanceof ApiError) {
      for (const [k, v] of Object.entries(e.headers)) reply.header(k, v);
      return reply.status(e.status).send(errorBody(e.code, req.id, e.violations, e.conflict));
    }
    req.log.error({ err: e, requestId: req.id }, 'unhandled error');
    return reply.status(503).send(errorBody('SERVICE_UNAVAILABLE', req.id));
  }
  req.log.warn({ err, requestId: req.id }, 'framework error');
  return reply.status(400).send(errorBody('BAD_REQUEST', req.id));
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  if (!deps.cursorSecret || deps.cursorSecret.length < 32) throw new Error('cursorSecret 至少 32 字符');
  const app = Fastify({
    genReqId: () => randomUUID(),
    logger: deps.logger ?? false,
    bodyLimit: 64 * 1024,
    frameworkErrors: (err, req, reply) => onFrameworkError(deps, err, req, reply),
  });

  // 内置的 application/json / text/plain 解析器对空体与字符串各有自己的处理，这里统一移除：所有类型只走下面的解析器。
  app.removeAllContentTypeParsers();
  // 契约只有 400/401/404/409/422/503：缺失 Content-Type 或非 JSON 类型的请求体也按 JSON 解析，语法错误归 400。
  // 空请求体按"无请求体"处理（body 为 undefined）：要求请求体的操作由 validateJsonBody 回 400，无请求体的操作
  // （requestRecognition、DELETE 类）无论是 Content-Length: 0 还是不带 Content-Type 都一样受理。
  app.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => {
    if (String(body).trim() === '') return done(null, undefined);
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
    await authenticate(deps, req, reply);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) {
      for (const [k, v] of Object.entries(err.headers)) reply.header(k, v);
      return reply.status(err.status).send(errorBody(err.code, req.id, err.violations, err.conflict));
    }
    const code = (err as { code?: unknown }).code;
    if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      // 路由级 bodyLimit 兜底（会话声明上限先于它生效）：413 + 关闭连接，让客户端停止发送
      reply.header('connection', 'close');
      return reply.status(413).send(errorBody('PAYLOAD_TOO_LARGE', req.id, [{ field: 'content', reason: 'out_of_range' }]));
    }
    if (typeof code === 'string' && code.startsWith('FST_ERR_CTP')) {
      return reply.status(400).send(errorBody('BAD_REQUEST', req.id));
    }
    // 依赖/持久化故障或任何未预期错误：不向客户端输出细节，客户端保留同一幂等键重试（AC-012）。
    req.log.error({ err, requestId: req.id }, 'unhandled error');
    return reply.status(503).send(errorBody('SERVICE_UNAVAILABLE', req.id));
  });
  app.setNotFoundHandler((req, reply) => reply.status(404).send(errorBody('NOT_FOUND', req.id)));

  // 识别任务执行器在 API 进程内运行：启动时接管上次中断的任务，关闭前等待在途任务（有上限）
  const executor = new RecognitionExecutor({ pool: deps.pool, storage: deps.storage, port: deps.recognition ?? new DeterministicStandIn(), log: app.log });
  app.addHook('onReady', async () => {
    await executor.recover();
  });
  app.addHook('onClose', async () => {
    await executor.drain();
  });

  registerRoutes(app, { pool: deps.pool, cursorSecret: deps.cursorSecret });
  await app.register(documentRoutes, { pool: deps.pool, cursorSecret: deps.cursorSecret, storage: deps.storage });
  await app.register(reviewRoutes, { pool: deps.pool, executor, detector: deps.duplicateDetector ?? new DeterministicStandIn() });
  await app.register(indicatorRoutes, { pool: deps.pool, cursorSecret: deps.cursorSecret });
  return app;
}
