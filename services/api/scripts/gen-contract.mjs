// 从 ../../specs/contracts/openapi.json 生成服务端使用的契约片段（src/http/contract.generated.json）。
// 输出必须可复现：tests/integration/contract.test.mjs 会重新生成并逐字节比对。
// 只解析文档内 $ref（#/components/...），遇到外部 $ref 直接失败，避免静默遗漏。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = resolve(here, '../../../specs/contracts/openapi.json');
const outPath = resolve(here, '../src/http/contract.generated.json');
const raw = readFileSync(sourcePath);
const doc = JSON.parse(raw.toString('utf8'));

function deref(node, seen = new Set()) {
  if (Array.isArray(node)) return node.map(n => deref(n, seen));
  if (node && typeof node === 'object') {
    if (typeof node.$ref === 'string') {
      if (!node.$ref.startsWith('#/')) throw new Error(`外部 $ref 不受支持: ${node.$ref}`);
      if (seen.has(node.$ref)) throw new Error(`循环 $ref: ${node.$ref}`);
      const target = node.$ref.slice(2).split('/').reduce((o, k) => o?.[k], doc);
      if (target === undefined) throw new Error(`无法解析 $ref: ${node.$ref}`);
      return deref(target, new Set(seen).add(node.$ref));
    }
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, deref(v, seen)]));
  }
  return node;
}

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const operations = {};
for (const [path, item] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (!METHODS.has(method)) continue;
    const body = op.requestBody?.content?.['application/json']?.schema ?? null;
    const responses = {};
    for (const [status, ref] of Object.entries(op.responses)) {
      const r = deref(ref);
      responses[status] = {
        description: r.description ?? '',
        headers: Object.fromEntries(Object.entries(r.headers ?? {}).map(([h, v]) => [h, { schema: deref(v.schema), required: v.required === true }])),
        schema: r.content?.['application/json']?.schema ? deref(r.content['application/json'].schema) : null,
      };
    }
    operations[op.operationId] = {
      method: method.toUpperCase(),
      path,
      parameters: (op.parameters ?? []).map(p => deref(p)).map(p => ({ name: p.name, in: p.in, required: p.required === true, schema: p.schema })),
      request: body ? deref(body) : null,
      responses,
    };
  }
}
const out = { generatedFrom: '../../specs/contracts/openapi.json', sourceSha256: createHash('sha256').update(raw).digest('hex'), operations };
writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
console.log(`contract.generated.json: ${Object.keys(operations).length} operations, source ${out.sourceSha256.slice(0, 12)}…`);
