// 从 openapi.json 生成的契约（scripts/gen-contract.mjs）驱动请求校验与 Ajv 错误 → Violation 映射。
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsDefault from 'ajv-formats';
import type { AnySchema, AnySchemaObject, ErrorObject, Plugin, ValidateFunction } from 'ajv';
import contract from './http/contract.generated.json' with { type: 'json' };
import { ApiError, type Violation, type ViolationReason } from './errors.js';

export type OperationId = Extract<keyof typeof contract.operations, string>;
export interface Operation {
  method: string;
  path: string;
  /** 匿名入口（契约 security: [{}]）：不需要 Bearer，也没有 Idempotency-Key。 */
  anonymous: boolean;
  parameters: { name: string; in: string; required: boolean; schema: AnySchemaObject }[];
  request: AnySchemaObject | null;
  responses: Record<string, { description: string; headers: Record<string, { schema: AnySchema; required: boolean }>; schema: AnySchema | null }>;
}

const ops = contract.operations as unknown as Record<string, Operation>;
export const sourceSha256: string = contract.sourceSha256;

// ajv-formats 是 CJS 包但 d.ts 用 ESM 语法；NodeNext 下默认导入的类型是模块命名空间，运行时却是函数本身。
const addFormats = ((addFormatsDefault as unknown as { default?: Plugin<unknown> }).default ?? addFormatsDefault) as Plugin<unknown>;

export function makeAjv(): Ajv2020 {
  // verbose：错误对象携带 data，供 minLength 判定“空串=缺失”；只在出错时有开销
  const ajv = new Ajv2020({ strict: false, allErrors: true, verbose: true });
  addFormats(ajv);
  return ajv;
}

function fieldName(e: ErrorObject): string {
  if (e.keyword === 'required') return String(e.params.missingProperty);
  if (e.keyword === 'additionalProperties') return String(e.params.additionalProperty);
  return e.instancePath.replace(/^\//, '').replaceAll('/', '.') || 'body';
}

/** Ajv 错误 → 契约 Violation。只暴露字段路径，不暴露值。 */
export function toViolations(errors: ErrorObject[] | null | undefined): Violation[] {
  const out: Violation[] = [];
  // anyOf/oneOf（DocumentPatch 的字段动作、PartialDate 等）：各分支的子错误只保留合成错误本身，
  // 字段名定位到该字段并统一 invalid；否则会把每个分支的 required 都报出来，既误导又可能暴露结构。
  const list = errors ?? [];
  const composite = list.some(e => e.keyword === 'anyOf' || e.keyword === 'oneOf');
  const visible = composite ? list.filter(e => !/\/(anyOf|oneOf)\/\d+\//.test(e.schemaPath ?? '')) : list;
  if (composite) {
    // 例外：各分支都因同一个多余字段被拒（addMember 201 的 oneOf 等），该字段确实不属于任何分支，
    // 按 unknown_field 报出——否则客户端只能拿到「body invalid」，不知道该删哪个字段。
    const groups = new Map<string, { branches: Set<string>; unknown: Map<string, Set<string>> }>();
    for (const e of list) {
      const m = /^(.*\/(?:anyOf|oneOf)\/\d+)(\/.+)$/.exec(e.schemaPath ?? '');
      if (!m) continue;
      const branch = m[1] as string;
      const groupKey = branch.replace(/\/(?:anyOf|oneOf)\/\d+$/, '');
      const g = groups.get(groupKey) ?? { branches: new Set<string>(), unknown: new Map<string, Set<string>>() };
      groups.set(groupKey, g);
      g.branches.add(branch);
      if (e.keyword === 'additionalProperties') {
        const prop = fieldName(e);
        g.unknown.set(prop, (g.unknown.get(prop) ?? new Set<string>()).add(branch));
      }
    }
    for (const g of groups.values()) {
      for (const [prop, who] of g.unknown) {
        if (g.branches.size > 0 && who.size === g.branches.size) out.push({ field: prop, reason: 'unknown_field' });
      }
    }
  }
  for (const e of visible) {
    const field = fieldName(e);
    let reason: ViolationReason;
    switch (e.keyword) {
      case 'required':
        reason = 'required';
        break;
      case 'additionalProperties':
        reason = 'unknown_field';
        break;
      case 'maxLength':
      case 'maxItems':
        reason = 'too_long';
        break;
      case 'minLength':
        reason = e.data === '' ? 'required' : 'out_of_range';
        break;
      case 'minimum':
      case 'maximum':
      case 'exclusiveMinimum':
      case 'exclusiveMaximum':
        reason = 'out_of_range';
        break;
      default:
        reason = 'invalid';
    }
    // 同一字段只保留一条，按信息量取最具体的原因（如空串同时触发 pattern 与 minLength → required）
    const rank: Record<ViolationReason, number> = { required: 0, unknown_field: 1, too_long: 2, out_of_range: 3, invalid: 4 };
    const existing = out.find(x => x.field === field);
    if (!existing) out.push({ field, reason });
    else if (rank[reason] < rank[existing.reason]) existing.reason = reason;
  }
  return out;
}

const cache = new Map<string, ValidateFunction>();
function validator(key: string, schema: AnySchema): ValidateFunction {
  const cached = cache.get(key);
  if (cached) return cached;
  const v = makeAjv().compile(schema);
  cache.set(key, v);
  return v;
}

export function allOperations(): Record<string, Operation> {
  return ops;
}

export function operation(id: OperationId): Operation {
  const op = ops[id];
  if (!op) throw new Error(`未知 operationId: ${id}`);
  return op;
}

export function parameter(id: OperationId, location: 'header' | 'query' | 'path'): Record<string, Operation['parameters'][number]> {
  return Object.fromEntries(operation(id).parameters.filter(p => p.in === location).map(p => [p.name, p]));
}

/** 校验单个参数（原始字符串），失败返回 Violation，字段名用参数名。 */
export function validateParam(id: OperationId, location: 'header' | 'query' | 'path', field: string, raw: string): Violation[] {
  const schema = operation(id).parameters.find(p => p.in === location && p.name === field)?.schema;
  if (!schema) throw new Error(`契约未定义参数: ${id} ${location} ${field}`);
  // 缓存键含操作与位置：不同操作的同名参数 schema 可以不同，不能静默复用
  const v = validator(`param:${id}:${location}:${field}`, schema);
  if (raw === '') return [{ field, reason: 'required' }];
  let value: unknown = raw;
  if (schema.type === 'integer') {
    if (!/^(0|-?[1-9]\d*)$/.test(raw)) return [{ field, reason: 'invalid' }];
    value = Number(raw);
  }
  // 查询串里只有字符串：布尔参数只接受 true/false 的字面拼写，其余 invalid
  if (schema.type === 'boolean') {
    if (raw === 'true') value = true;
    else if (raw === 'false') value = false;
    else return [{ field, reason: 'invalid' }];
  }
  return v(value) ? [] : toViolations(v.errors).map(x => ({ ...x, field }));
}

/** 校验请求体（已解析 JSON）。未知字段由 additionalProperties:false 拒绝。 */
export function validateBody(id: OperationId, body: unknown): Violation[] {
  const op = operation(id);
  if (!op.request) return [];
  const v = validator(`body:${id}`, op.request);
  return v(body) ? [] : toViolations(v.errors);
}

/** 响应校验供测试使用（生产路径不校验响应，避免开销）。 */
export function validateResponse(id: OperationId, status: number, body: unknown): Violation[] | null {
  const r = operation(id).responses[String(status)];
  if (!r?.schema) return [{ field: 'response', reason: 'invalid' }];
  const v = validator(`response:${id}:${status}`, r.schema);
  return v(body) ? null : toViolations(v.errors);
}
