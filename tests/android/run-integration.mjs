#!/usr/bin/env node
// TASK-002 集成证据运行器：真实 services/api（embedded PostgreSQL，身份为夹具 ok.<name>）+ Android API 客户端
// （Gradle 模块 :test-api 的 integrationTest），外加应用模块自身的 JVM 单元测试（:app:testDebugUnitTest，
// 不含需要真机或排练参数的界面用例）。本机或服务器（需 JDK 17 + Android SDK）运行：
//   node tests/android/run-integration.mjs [--gradle <gradle 可执行文件>]
// 退出码：0 = 全部通过；1 用法错误（或运行器自身异常）；2 结果缺失；3 有跳过；4 有失败；5 写入量不符。
// 多档同时命中时取 EXIT_ORDER 里靠前的一档（每一档各打一行日志）；Gradle 自己的退出码不外传，只留在日志里。
// 身份夹具只验证切片边界，不代表真实登录（DEC-005 未决）。
import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { counts, seedFamily, startHarness } from '../integration/harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const androidDir = join(repoRoot, 'apps/android');
const resultsDir = join(here, 'api/build/test-results');
const appResultsDir = join(androidDir, 'app/build/test-results/testDebugUnitTest');

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const gradleBin = arg('--gradle') || process.env.FH_GRADLE || join(androidDir, 'gradlew');

// 客户端测试新建：A 家庭 7 名患者（AC-003 ×4、AC-005 ×1、校验 ×1、并发 ×1）、1 个家庭（及其 1 条管理员资格）；
// SLC-006 用例只归档资料、关注指标，不新建患者/家庭/资格，404/422/409 路径也不得产生写入
const EXPECTED = { patients: 7, families: 1, memberships: 1 };
const EXIT_ORDER = [4, 2, 3, 5]; // 多档同时命中时取靠前者：有失败 > 结果缺失 > 有跳过 > 写入量不符

function log(msg) { process.stdout.write(`${msg}\n`); }

function parseJUnitXml(file) {
  const xml = readFileSync(file, 'utf8');
  const head = /<testsuite\b[^>]*>/.exec(xml)?.[0] ?? '';
  const num = (name) => Number(new RegExp(`\\b${name}="([^"]*)"`).exec(head)?.[1] ?? 0);
  const failures = [...xml.matchAll(/<testcase\b((?:[^>/]|\/(?!>))*)>([\s\S]*?)<\/testcase>/g)]
    .filter((m) => /<failure\b|<error\b/.test(m[2]))
    .map((m) => `${/name="([^"]*)"/.exec(m[1])?.[1] ?? '?'}: ${/message="([^"]*)"/.exec(m[2])?.[1]?.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').slice(0, 300) ?? 'failed'}`);
  const skipped = [...xml.matchAll(/<testcase\b((?:[^>/]|\/(?!>))*)>([\s\S]*?)<\/testcase>/g)].filter((m) => /<skipped\b/.test(m[2])).length;
  return { tests: num('tests'), failures: num('failures') + num('errors'), skipped, failureMessages: failures };
}

/** 汇总一个结果目录里本次运行（修改时间不早于 since）生成的 JUnit XML。 */
function summarize(dir, label, since) {
  let files = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.xml') && statSync(join(dir, f)).isFile() && statSync(join(dir, f)).mtimeMs >= since); } catch { files = []; }
  const agg = files.map((f) => parseJUnitXml(join(dir, f))).reduce((a, r) => ({
    tests: a.tests + r.tests, failures: a.failures + r.failures, skipped: a.skipped + r.skipped, failureMessages: [...a.failureMessages, ...r.failureMessages],
  }), { tests: 0, failures: 0, skipped: 0, failureMessages: [] });
  log(`[junit] ${label}: ${agg.tests} 个用例，失败 ${agg.failures}，跳过 ${agg.skipped}（${files.length} 个结果文件）`);
  agg.failureMessages.forEach((m) => log(`[junit]   ✗ ${m}`));
  return agg;
}

/** 异步运行子进程并转发输出：期间事件循环继续运转，同一进程里的 services/api 才能响应测试请求（spawnSync 会把它堵死）。 */
function run(cmd, cmdArgs, options) {
  return new Promise((resolve) => {
    const child = spawn(cmd, cmdArgs, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    const forward = (chunk) => process.stdout.write(chunk);
    child.stdout.on('data', forward);
    child.stderr.on('data', forward);
    child.on('error', (e) => { log(`[proc] ✗ 无法启动 ${cmd}: ${e.message}`); resolve(1); });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

/** 被测代码的提交与是否含未提交改动：证据必须能对应到确定的代码版本。 */
function gitHead() {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: repoRoot, encoding: 'utf8' }).trim();
    return dirty ? `${head}（含未提交改动）` : `${head}（工作区干净）`;
  } catch (e) {
    return `无法取得（${e.message.split('\n')[0]}）`;
  }
}

/**
 * 嵌入式 PostgreSQL 的编码跟随环境 locale：POSIX 环境（构建服务器）下 initdb 得到 SQL_ASCII，
 * 服务端 MATCH_SQL 的 position()/substr() 就按字节计，契约要求的「码点偏移」会错位
 * （标题「血小板复查」命中「复查」得 start=9 而非 3）。harness 没有暴露编码选项（见 TASK-010 台账），
 * 这里只在 initdb / postgres 进程启动期间给出 UTF-8 locale，启动后校验编码，不是 UTF8 就响亮失败。
 */
async function startHarnessUtf8() {
  const current = process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || '';
  const was = process.env.LC_ALL;
  if (!/utf-?8/i.test(current)) process.env.LC_ALL = 'C.utf8';
  try {
    const h = await startHarness();
    const encoding = (await h.pool.query('show server_encoding')).rows[0].server_encoding;
    log(`db: server_encoding=${encoding}`);
    if (encoding !== 'UTF8') throw new Error(`嵌入式数据库编码必须是 UTF8（契约的码点偏移依赖它），实际 ${encoding}`);
    return h;
  } finally {
    if (was === undefined) delete process.env.LC_ALL; else process.env.LC_ALL = was;
  }
}

async function main() {
  log(`repo: ${repoRoot}`);
  log(`gradle: ${gradleBin}`);
  log(`node: ${process.version}  时间: ${new Date().toISOString()}`);
  log(`git: ${gitHead()}`);

  const h = await startHarnessUtf8();
  let exitCode = 0;
  try {
    // ---------- 夹具 ----------
    const A = await seedFamily(h, { displayName: '甲家庭', members: [{ name: 'and-admin', role: 'admin' }, { name: 'and-member', role: 'member' }, 'and-both'] });
    const P = await seedFamily(h, {
      displayName: '分页家庭', members: [{ name: 'and-admin', role: 'admin' }, { name: 'and-member', role: 'member' }],
      patients: Array.from({ length: 25 }, (_, i) => ({ displayName: `种子患者${String(i + 1).padStart(2, '0')}`, birthDate: i % 2 ? `2016-0${(i % 9) + 1}-1${i % 9}` : null })),
    });
    const B = await seedFamily(h, { displayName: '乙家庭', members: [{ name: 'and-outsider', role: 'admin' }, 'and-both'], patients: [{ displayName: '乙家患者', birthDate: '1955-03-08' }] });
    const C = await seedFamily(h, { displayName: '丙家庭', members: [{ name: 'and-outsider', role: 'admin' }], patients: [{ displayName: '丙家患者' }] });
    const E = await seedFamily(h, { displayName: '空家庭', members: [{ name: 'and-empty', role: 'admin' }] });
    h.account('and-revoked');
    await h.ensureAccounts();

    await h.app.listen({ host: '127.0.0.1', port: 0 });
    const address = h.app.server.address();
    const apiUrl = typeof address === 'object' && address ? `http://127.0.0.1:${address.port}` : address;
    const fixtures = {
      tokens: {
        'and-admin': h.token('and-admin'), 'and-member': h.token('and-member'), 'and-both': h.token('and-both'),
        'and-outsider': h.token('and-outsider'), 'and-empty': h.token('and-empty'), 'and-revoked': 'revoked.and-revoked',
      },
      families: { A: A.familyId, P: P.familyId, B: B.familyId, C: C.familyId, E: E.familyId },
      // inP / inP2：分页家庭 P 的前两位患者，SLC-006 集成用例各自独占一位（指标与关注按患者统计，互不干扰）
      patients: { inB: B.patientIds[0], inC: C.patientIds[0], inP: P.patientIds[0], inP2: P.patientIds[1] },
    };
    const before = await counts(h);
    log(`[api] 服务已监听 ${apiUrl}；夹具：A/P/B/C/E 五个家庭，P 含 25 名患者；基线 ${JSON.stringify(before)}`);

    // ---------- Gradle：:test-api:test + :test-api:integrationTest + :app:testDebugUnitTest ----------
    // 应用模块的单元测试只跑 app.familyhealth.android.*（界面状态机等纯 JVM 用例）；设备用例（app.familyhealth.device.*）
    // 需要运行器注入的参数，由 run-device.mjs 负责，这里不跑。
    // 只统计本次运行产生的结果文件：先清掉历史结果，再按修改时间过滤，重复运行不会混入旧结果
    rmSync(resultsDir, { recursive: true, force: true });
    rmSync(appResultsDir, { recursive: true, force: true });
    const startedAt = Date.now();
    // --continue：Gradle 遇到失败默认就此停下，后面的套件根本不跑；三个套件都要跑完，结果才完整
    const code = await run(gradleBin, [
      ':test-api:test', ':test-api:integrationTest', ':app:testDebugUnitTest', '--tests', 'app.familyhealth.android.*', '--console=plain', '--no-daemon', '--continue',
    ], {
      cwd: androidDir,
      env: { ...process.env, FH_API_URL: apiUrl, FH_FIXTURES: JSON.stringify(fixtures) },
    });
    // Gradle 的退出码不直接外传（构建失败与用例失败都是 1，分不清）：退出码一律按下面的结果分类，原始码只留在这一行日志里
    log(`[gradle] exit ${code}`);

    const unit = summarize(join(resultsDir, 'test'), '单元（MockWebServer / 状态机 / 输入校验）', startedAt);
    const integration = summarize(join(resultsDir, 'integrationTest'), '集成（真实 services/api）', startedAt);
    const appUnit = summarize(appResultsDir, '应用单元（界面层状态，不含设备用例）', startedAt);
    const suites = [unit, integration, appUnit];
    // 退出码取命中的最严重一档（4 有失败 > 2 结果缺失 > 3 有跳过 > 5 写入量不符），每一档各打一行日志
    const problems = [];
    if (suites.some((s) => s.tests === 0)) { log('[junit] ✗ 结果缺失（0 个用例）'); problems.push(2); }
    if (suites.some((s) => s.skipped)) { log('[junit] ✗ 存在跳过的用例'); problems.push(3); }
    if (suites.some((s) => s.failures)) problems.push(4);
    // 结果齐全且没有失败，Gradle 却非零退出：不能算通过，按失败处理
    if (code !== 0 && problems.length === 0) { log('[gradle] ✗ Gradle 非零退出而结果里没有失败——按失败处理'); problems.push(4); }

    const after = await counts(h);
    const delta = Object.fromEntries(Object.keys(EXPECTED).map((k) => [k, after[k] - before[k]]));
    log(`[db] 写入增量 ${JSON.stringify(delta)}，期望 ${JSON.stringify(EXPECTED)}`);
    const mismatch = Object.keys(EXPECTED).filter((k) => delta[k] !== EXPECTED[k]);
    if (mismatch.length) { log(`[db] ✗ 写入量不符：${mismatch.join(', ')}（404/401/422/409 路径不得产生写入）`); problems.push(5); }
    exitCode = exitCode || EXIT_ORDER.find((c) => problems.includes(c)) || 0;
    log(exitCode === 0 ? 'RESULT PASS' : `RESULT FAIL (${exitCode})`);
  } finally {
    await h.stop();
  }
  process.exit(exitCode);
}

main().catch((e) => { console.error(e); process.exit(1); });
