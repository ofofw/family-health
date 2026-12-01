// 契约层测试：
// 1) 生成物新鲜度：gen-contract.mjs 重新生成后与入库文件逐字节一致，sourceSha256 = sha256(openapi.json)
// 2) 运行时栈兼容：服务端实际使用的 Ajv 2020 配置接受契约中的每个示例，且拒绝被破坏的示例
// 3) 生成物覆盖 openapi 的全部操作、路径、状态码与响应头声明
import { test } from 'node:test';
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { validateBody, validateParam, validateResponse, operation, parameter, makeAjv, sourceSha256 } from '../../services/api/dist/contract.js';

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = join(here, '../../services/api');
const openapiPath = join(here, '../../specs/contracts/openapi.json');
const generatedPath = join(apiDir, 'src/http/contract.generated.json');
const openapi = JSON.parse(readFileSync(openapiPath, 'utf8'));
const generated = JSON.parse(readFileSync(generatedPath, 'utf8'));

test('生成物新鲜：重新生成与入库文件逐字节一致，sourceSha256 与 openapi.json 一致', () => {
  execFileSync(process.execPath, ['scripts/gen-contract.mjs'], { cwd: apiDir });
  const onDisk = readFileSync(generatedPath, 'utf8');
  assert.equal(onDisk, JSON.stringify(generated, null, 2) + '\n', '重新生成后内容变化');
  const sha = createHash('sha256').update(readFileSync(openapiPath)).digest('hex');
  assert.equal(generated.sourceSha256, sha);
  assert.equal(sourceSha256, sha);
});

const resolveRef = p => (p.$ref ? openapi.components.parameters[p.$ref.split('/').at(-1)] : p);
const resolveResponse = r => (r.$ref ? openapi.components.responses[r.$ref.split('/').at(-1)] : r);

test('生成物覆盖 openapi 全部操作：路径、方法、参数、状态码与响应头', () => {
  const expected = [];
  for (const [path, item] of Object.entries(openapi.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      expected.push([op.operationId, path, method]);
      const gen = generated.operations[op.operationId];
      assert.ok(gen, `缺操作 ${op.operationId}`);
      assert.equal(gen.path, path);
      assert.equal(gen.method, method.toUpperCase());
      for (const p of (op.parameters ?? []).map(resolveRef)) assert.ok(gen.parameters.some(g => g.name === p.name && g.in === p.in), `${op.operationId} 缺参数 ${p.name}`);
      assert.deepEqual(Object.keys(gen.responses).sort(), Object.keys(op.responses).sort(), `${op.operationId} 状态码集合`);
      for (const [status, resp] of Object.entries(op.responses)) {
        assert.deepEqual(Object.keys(gen.responses[status].headers).sort(), Object.keys(resolveResponse(resp).headers ?? {}).sort(), `${op.operationId} ${status} 响应头`);
      assert.ok(gen.responses[status].headers['Cache-Control'], `${op.operationId} ${status} 必须声明 Cache-Control`);
      assert.equal(gen.responses[status].headers['X-Request-Id']?.required, true, `${op.operationId} ${status} 必须声明必备响应头 X-Request-Id`);
      assert.equal(gen.responses[status].headers['Cache-Control']?.required, true, `${op.operationId} ${status} 必须声明必备响应头 Cache-Control`);
      }
    }
  }
  assert.equal(Object.keys(generated.operations).length, expected.length);
  for (const [id, path] of expected) assert.equal(operation(id).path, path);
});

test('运行时 Ajv 接受契约全部示例，并拒绝被破坏的示例', () => {
  const ajv = makeAjv();
  // 请求体示例多用 $ref 指向 components；注册整份 openapi 后按引用取校验器
  ajv.addSchema({ ...openapi, $id: 'contract' });
  const exampleValidator = schema =>
    schema.$ref ? ajv.getSchema('contract' + schema.$ref) : ajv.compile(schema);
  let examples = 0;
  for (const op of Object.values(openapi.paths)) {
    for (const method of ['get', 'post']) {
      const spec = op[method];
      if (!spec) continue;
      const req = spec.requestBody?.content?.['application/json'];
      if (req?.schema && req.examples) {
        for (const [name, ex] of Object.entries(req.examples)) {
          const v = exampleValidator(req.schema);
          assert.ok(v, `无法解析 ${spec.operationId} 请求 schema`);
          assert.ok(v(ex.value), `${spec.operationId} 请求示例 ${name} 被拒: ${JSON.stringify(v.errors)}`);
          examples++;
        }
        assert.deepEqual(validateBody(spec.operationId, Object.values(req.examples)[0].value), []);
        const bad = { ...Object.values(req.examples)[0].value, accountId: 'u-1' };
        assert.ok(validateBody(spec.operationId, bad).some(v => v.reason === 'unknown_field'));
        assert.ok(validateBody(spec.operationId, {}).some(v => v.reason === 'required'), `${spec.operationId} 空对象应 required`);
      }
      for (const [status, resp] of Object.entries(spec.responses)) {
        for (const [media, m] of Object.entries(resp.content ?? {})) {
          if (media !== 'application/json' || !m.examples) continue;
          for (const [name, ex] of Object.entries(m.examples)) {
            const v = exampleValidator(m.schema);
            assert.ok(v, `无法解析 ${spec.operationId} ${status} schema`);
            assert.ok(v(ex.value), `${spec.operationId} ${status} 示例 ${name} 被拒: ${JSON.stringify(v.errors)}`);
            assert.equal(validateResponse(spec.operationId, Number(status), ex.value), null);
            const broken = { ...ex.value, unexpectedField: 1 };
            assert.ok(validateResponse(spec.operationId, Number(status), broken)?.some(x => x.reason === 'unknown_field'), `${spec.operationId} ${status} 应拒绝未知字段`);
            examples++;
          }
        }
      }
    }
  }
  assert.ok(examples >= 8, `示例数量 ${examples}`);
});

test('参数校验器：Idempotency-Key 与 pageSize 的格式与边界', () => {
  // reason 映射（契约只枚举 5 种，具体归属是工程选择，见 src/contract.ts toViolations）：
  // 缺失/空串 → required；超长 → too_long；长度或数值不在允许范围（含短于 minLength）→ out_of_range；类型/格式 → invalid
  const K = 'createFamily', KH = ['header', 'Idempotency-Key'], Q = ['query', 'pageSize'];
  assert.deepEqual(validateParam(K, ...KH, 'a'.repeat(16)), []);
  assert.deepEqual(validateParam(K, ...KH, 'a'.repeat(128)), []);
  assert.deepEqual(validateParam(K, ...KH, 'short'), [{ field: 'Idempotency-Key', reason: 'out_of_range' }]);
  assert.deepEqual(validateParam(K, ...KH, ''), [{ field: 'Idempotency-Key', reason: 'required' }]);
  assert.ok(validateParam(K, ...KH, 'has space in it and long').some(v => v.reason === 'invalid'));
  assert.ok(validateParam(K, ...KH, 'a'.repeat(129)).some(v => v.reason === 'too_long'));
  for (const [raw, reason] of [['0', 'out_of_range'], ['101', 'out_of_range'], ['-1', 'out_of_range'], ['abc', 'invalid'], ['1.5', 'invalid'], ['1e2', 'invalid']]) {
    assert.deepEqual(validateParam('listPatients', ...Q, raw), [{ field: 'pageSize', reason }]);
  }
  assert.deepEqual(validateParam('listPatients', ...Q, '50'), []);
  assert.ok(validateParam('listPatients', 'query', 'cursor', 'x'.repeat(5000))[0].reason === 'too_long');
  // 契约未定义的参数不得被静默接受
  assert.throws(() => validateParam('createFamily', 'query', 'nope', 'x'), /契约未定义参数/);
  const keySchema = parameter('createFamily', 'header')['Idempotency-Key'].schema;
  const plain = new Ajv2020({ strict: false, allErrors: true });
  addFormats(plain);
  assert.equal(typeof plain.compile(keySchema), 'function', '测试侧 Ajv 与 formats 可用');
});
