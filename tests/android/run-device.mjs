#!/usr/bin/env node
// 设备证据运行器（TASK-002 SLC-001 家庭档案；TASK-006/008 SLC-002 疑点核对）：真机（USB/adb）+ 真实 services/api（embedded PostgreSQL，身份为夹具）+ 调试包。
// 前置：adb 可见设备（adb devices）、JDK 17 + Android SDK、服务器/电脑可跑 Gradle。手机经 adb reverse 访问 127.0.0.1:<端口>；
// 手机须已解锁（带密码的锁屏自动化解不开，运行器只唤醒屏幕并保持常亮）。
//   node tests/android/run-device.mjs [--mode normal|large-font|talkback] [--port 3000] [--gradle <gradle>] [--serial <adb 序列号>] [--uninstall]
//   node tests/android/run-device.mjs --rehearse [--mode normal|large-font]     # JVM 排练（Robolectric）：同一份用例先在 JVM 上自查，不是设备证据
//     normal     ：字体缩放 1.0，触摸浏览（TalkBack）必须关闭——设备上开着会先临时关掉、结束后恢复
//     large-font ：字体缩放 2.0（AC-401 字体放大），触摸浏览同上
//     talkback   ：字体缩放 2.0 + TalkBack 开启；设备必须装有 TalkBack，开启后由用例断言触摸浏览确实生效
//                 （朗读内容需另行录屏/人工确认，本脚本只恢复现场；默认保留已安装的调试包，--uninstall 结束后卸载）
// 排练需要 JDK 17 + Android SDK；Robolectric 首次运行会下载 android-all（可用环境变量 FH_ROBOLECTRIC_REPO 指定镜像仓库地址）。
// 退出码：0 = 全部通过；1 用法错误（或运行器自身异常，带堆栈）；2 结果缺失；3 有跳过；4 有失败；5 写入量不符；
// 6 环境缺失（无设备、设备中途离线、无 TalkBack、无障碍设置未生效、adb 失败）。口径与 tests/android/README.md 一致。
// 多档同时命中时取 EXIT_ORDER 里靠前的一档（每一档各打一行日志）；Gradle 自己的退出码不外传，只留在日志里。
// 身份夹具不代表真实登录（DEC-005 未决）。
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { counts, seedFamily, startHarness } from '../integration/harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const androidDir = join(repoRoot, 'apps/android');
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const rehearse = args.includes('--rehearse');
const resultsRoot = rehearse
  ? join(androidDir, 'app/build/test-results/testDebugUnitTest')
  : join(here, 'device/build/outputs/androidTest-results/connected');

const mode = arg('--mode') || 'normal';
const port = Number(arg('--port') || process.env.FH_DEVICE_PORT || 3000);
const gradleBin = arg('--gradle') || process.env.FH_GRADLE || join(androidDir, 'gradlew');
const serial = arg('--serial') || process.env.ANDROID_SERIAL || '';
const talkbackService = process.env.FH_TALKBACK_SERVICE || 'com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService';
const talkbackPackage = talkbackService.split('/')[0];
const uninstallAfter = args.includes('--uninstall');
const installedPackages = ['app.familyhealth.android.debug', 'app.familyhealth.devicetest'];

const FONT_SCALE = mode === 'normal' ? 1.0 : 2.0;
const TALKBACK_ON = mode === 'talkback';
const EXPECTED = { patients: 1, families: 0, memberships: 0 }; // 界面测试新建 1 名患者（显示名“界面测试xxxx”）；资料、识别与核对不在这三项里
// 运行器收尾时核对数据库终态（[db] 断言）：上传会话 6 个均已归档（ac119 两个 + 核对用例 1 个 + 查档用例 3 个，均经接口归档），资料 6 份均在档，
// 版本依次为 1（首次归档即成功）、3（另一份经“重试此项”补归档 + 回收站恢复）、5（核对用例：驳回日期、采纳类型、别人两次改动医疗机构）；
// 核对用例的数值：4 条已确认（替身给出的两条 + 重新识别后按现行服务端契约再次提出的两条，界面“全部确认”）、1 条已驳回（再次提出的数值经界面驳回，
// 再跑一次识别后仍按契约再次提出）。识别在后台完成、不改资料版本，
// ac119 两份资料的识别状态不在此断言。查档用例（Slice006）经接口归档 3 份：两份识别后采纳三个字段候选（版本 2）并确认替身给出的数值
// （每份 2 条，共 4 条已确认），一份上传后不归档（待归档，版本 1、无识别任务）。合计：会话 6、资料版本 1,1,2,2,3,5、已确认 8、已驳回 1。
const EXIT_ORDER = [4, 2, 3, 5]; // 多档同时命中时取靠前者：有失败 > 结果缺失 > 有跳过 > 写入量不符

function log(msg) { process.stdout.write(`${msg}\n`); }
function fail(msg, code) { log(`✗ ${msg}`); process.exit(code); }

/** 设备/构建机不满足前置条件（区别于用例失败与运行器自身缺陷）。 */
class EnvironmentError extends Error {}

let deviceOnline = false; // 已确认设备在线：此后 adb 失败按环境缺失处理
function adb(...cmd) {
  const r = spawnSync('adb', (serial ? ['-s', serial] : []).concat(cmd), { encoding: 'utf8' });
  if (r.status !== 0) {
    const detail = `adb ${cmd.join(' ')} 失败: ${(r.stderr || r.stdout || r.error?.message || '').trim()}`;
    // 确认过设备在线之后，任何 adb 失败都是环境问题（多半是设备中途离线），不是用例失败，也不是运行器缺陷
    if (deviceOnline) throw new EnvironmentError(`${detail}（设备是否中途离线或拒绝了该命令？现场原值见上方 [adb] 行）`);
    throw new Error(detail);
  }
  return r.stdout.trim();
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** 读一项系统设置；未设置时 adb 返回字面量 null。 */
function getSetting(namespace, name) {
  const value = adb('shell', 'settings', 'get', namespace, name);
  return value && value !== 'null' ? value : null;
}

function restoreSetting(namespace, name, value) {
  if (value === null) adb('shell', 'settings', 'delete', namespace, name);
  else adb('shell', 'settings', 'put', namespace, name, value);
}

function touchExplorationOn() {
  return getSetting('secure', 'accessibility_enabled') === '1' && !!getSetting('secure', 'enabled_accessibility_services');
}

/** 无障碍设置的生效是异步的：等到与期望一致，或超时返回 false（日志里保留现场值）。 */
async function waitTouchExploration(expectedOn) {
  for (let i = 0; i < 60; i += 1) {
    if (touchExplorationOn() === expectedOn) return true;
    await sleep(250);
  }
  return false;
}

function parseJUnitXml(file) {
  const xml = readFileSync(file, 'utf8');
  const head = /<testsuite\b[^>]*>/.exec(xml)?.[0] ?? '';
  const num = (name) => Number(new RegExp(`\\b${name}="([^"]*)"`).exec(head)?.[1] ?? 0);
  const failureMessages = [...xml.matchAll(/<testcase\b((?:[^>/]|\/(?!>))*)>([\s\S]*?)<\/testcase>/g)]
    .filter((m) => /<failure\b|<error\b/.test(m[2]))
    .map((m) => `${/name="([^"]*)"/.exec(m[1])?.[1] ?? '?'}: ${(/message="([^"]*)"/.exec(m[2])?.[1] ?? 'failed').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#10;/g, ' ').slice(0, 300)}`);
  return { tests: num('tests'), failures: num('failures') + num('errors'), skipped: num('skipped'), failureMessages };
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

function listXmlFiles(dir, out = []) {
  let entries = [];
  try { entries = readdirSync(dir); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) listXmlFiles(p, out);
    else if (e.endsWith('.xml')) out.push(p);
  }
  return out;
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

/** 真机模式：检查设备、记下现场原值，返回恢复函数。排练模式不碰任何设备。 */
function prepareDevice() {
  let devices;
  try { devices = adb('devices'); } catch (e) { fail(`${e.message}（需要 platform-tools 与可见设备）`, 6); }
  const online = devices.split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter(([s, st]) => s && st === 'device').map(([s]) => s);
  if (serial ? !online.includes(serial) : online.length !== 1) fail(`需要恰好一台在线设备，当前：${JSON.stringify(online)}`, 6);
  deviceOnline = true;
  log(`[adb] 设备: ${online.join(', ')}  ${adb('shell', 'getprop', 'ro.product.model')}  Android ${adb('shell', 'getprop', 'ro.build.version.release')}（API ${adb('shell', 'getprop', 'ro.build.version.sdk')}）`);
  log(`[adb] 屏幕 ${adb('shell', 'wm', 'size').replace('Physical size: ', '')}  密度 ${adb('shell', 'wm', 'density').replace('Physical density: ', '')}`);
  let talkbackApk = '';
  try { talkbackApk = adb('shell', 'pm', 'path', talkbackPackage); } catch { talkbackApk = ''; }
  if (TALKBACK_ON && !talkbackApk) {
    fail(`设备未安装 TalkBack（${talkbackPackage}）：talkback 模式不能名不副实地降级运行。可装 TalkBack 后重试，或改用 --mode large-font`, 6);
  }

  // ---------- 现场原值（进程被强杀无法自动恢复时，按这行手工还原）----------
  const origFont = getSetting('system', 'font_scale');
  const origServices = getSetting('secure', 'enabled_accessibility_services');
  const origA11yOn = getSetting('secure', 'accessibility_enabled');
  const origStayOn = getSetting('global', 'stay_on_while_plugged_in');
  const wasTouchOn = touchExplorationOn();
  const a11yTouched = TALKBACK_ON || wasTouchOn;
  log(`[adb] 现场原值：font_scale=${origFont ?? '未设置'}  accessibility_enabled=${origA11yOn ?? '未设置'}  enabled_accessibility_services=${origServices ?? '未设置'}  stay_on_while_plugged_in=${origStayOn ?? '未设置'}`);
  const restore = () => {
    // 逐项尽力恢复：一项失败（如厂商 ROM 拒绝某条 settings 命令、设备已离线）不挡住其余项
    const attempt = (what, fn) => { try { fn(); } catch (e) { log(`[adb] 恢复现场失败（${what}）: ${e.message}；现场原值见上方 [adb] 行`); } };
    attempt('font_scale', () => restoreSetting('system', 'font_scale', origFont));
    attempt('stay_on_while_plugged_in', () => restoreSetting('global', 'stay_on_while_plugged_in', origStayOn));
    if (a11yTouched) {
      attempt('enabled_accessibility_services', () => restoreSetting('secure', 'enabled_accessibility_services', origServices));
      attempt('accessibility_enabled', () => restoreSetting('secure', 'accessibility_enabled', origA11yOn));
    }
    attempt('端口反向映射', () => adb('reverse', '--remove', `tcp:${port}`));
    if (uninstallAfter) for (const pkg of installedPackages) attempt(`卸载 ${pkg}`, () => adb('uninstall', pkg));
  };
  process.on('SIGINT', () => { restore(); process.exit(130); });

  /** 把设备调到本模式要求的字体缩放与读屏状态；端口反向映射，让手机上的 127.0.0.1:<port> 指到本机。 */
  async function apply() {
    try {
      adb('reverse', `tcp:${port}`, `tcp:${port}`);
      adb('shell', 'settings', 'put', 'system', 'font_scale', String(FONT_SCALE));
      // 构建、安装可能要好几分钟，手机会自动锁屏，而界面用例要求亮屏且未锁定：唤醒屏幕，并在充电（USB）期间保持常亮。
      // 带密码/图案的锁屏解不开，只能事先手动解锁；用例开头会断言屏幕状态。
      adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
      adb('shell', 'wm', 'dismiss-keyguard');
      adb('shell', 'settings', 'put', 'global', 'stay_on_while_plugged_in', '7');
      if (TALKBACK_ON) {
        adb('shell', 'settings', 'put', 'secure', 'enabled_accessibility_services', talkbackService);
        adb('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '1');
      } else if (wasTouchOn) {
        log('[adb] 设备当前开着无障碍服务（触摸浏览），与本模式“TalkBack 关闭”不符：运行期间临时关闭，结束后恢复');
        adb('shell', 'settings', 'put', 'secure', 'accessibility_enabled', '0');
      }
    } catch (e) { throw new EnvironmentError(`设备设置未成功：${e.message}（现场原值见上方 [adb] 行）`); }
    if (a11yTouched && !(await waitTouchExploration(TALKBACK_ON))) {
      throw new EnvironmentError(`无障碍设置未按预期生效（期望触摸浏览${TALKBACK_ON ? '开启' : '关闭'}）：accessibility_enabled=${getSetting('secure', 'accessibility_enabled')} enabled_accessibility_services=${getSetting('secure', 'enabled_accessibility_services')}`);
    }
    log(`[adb] font_scale=${getSetting('system', 'font_scale')}  accessibility_enabled=${getSetting('secure', 'accessibility_enabled')}  enabled_accessibility_services=${getSetting('secure', 'enabled_accessibility_services')}  reverse: ${adb('reverse', '--list')}`);
  }

  // DEC-011：设备层证据必须标明来源，模拟器与真机由系统属性可辨（ro.kernel.qemu=1、ro.build.characteristics 含 emulator、ro.hardware 为 ranchu/goldfish、AVD 名），KVM 在宿主机侧
  const describe = () => ({
    device: adb('shell', 'getprop', 'ro.product.model'),
    provenance: {
      fingerprint: adb('shell', 'getprop', 'ro.build.fingerprint'),
      sdk: adb('shell', 'getprop', 'ro.build.version.sdk'),
      hardware: adb('shell', 'getprop', 'ro.hardware'),
      characteristics: adb('shell', 'getprop', 'ro.build.characteristics'),  // 模拟器镜像含 emulator
      qemu: adb('shell', 'getprop', 'ro.kernel.qemu'),
      avd: adb('shell', 'getprop', 'ro.boot.qemu.avd_name'),
      kvmOnHost: process.platform === 'linux' && existsSync('/dev/kvm') ? 'yes' : 'no',
    },
    api: `http://127.0.0.1:${port}`,
    accessibility: { accessibility_enabled: getSetting('secure', 'accessibility_enabled'), enabled_accessibility_services: getSetting('secure', 'enabled_accessibility_services') },
    fontScaleApplied: getSetting('system', 'font_scale'),
    original: { font_scale: origFont, accessibility_enabled: origA11yOn, enabled_accessibility_services: origServices, stay_on_while_plugged_in: origStayOn },
  });
  return { restore, apply, describe };
}

async function main() {
  const label = rehearse ? 'JVM 排练（Robolectric，不是设备证据）' : '设备（真机或模拟器，来源见 [device] 行）';
  log(`repo: ${repoRoot}`);
  log(`run: ${label}  mode: ${mode}（font_scale=${FONT_SCALE}，TalkBack=${TALKBACK_ON ? '开启' : '关闭'}）  port: ${port}  gradle: ${gradleBin}`);
  log(`node: ${process.version}  时间: ${new Date().toISOString()}`);
  log(`git: ${gitHead()}`);
  if (!['normal', 'large-font', 'talkback'].includes(mode)) fail(`未知模式 ${mode}`, 1);
  if (rehearse && TALKBACK_ON) fail('JVM 排练开不了 TalkBack：talkback 模式只能上真机', 1);

  let device;
  // 准备阶段只读设备信息、不改任何设置，这里失败无需恢复现场；失败一律按环境缺失（退出码 6），不带堆栈
  try { device = rehearse ? { restore: () => {}, apply: async () => {}, describe: () => ({ device: 'JVM（Robolectric）' }) } : prepareDevice(); }
  catch (e) { if (e instanceof EnvironmentError) fail(e.message, 6); throw e; }
  if (!rehearse) {
    // 读来源同样按环境缺失处理：设备此刻已确认在线，adb 失败多半是刚离线——退出码 6、不带堆栈（IR5A-01）
    try {
      const p = device.describe().provenance;
      log(`[device] 来源: fingerprint=${p.fingerprint} sdk=${p.sdk} hardware=${p.hardware} characteristics=${p.characteristics} qemu=${p.qemu || '0'} avd=${p.avd || '-'} 宿主机KVM=${p.kvmOnHost}`);
    } catch (e) { if (e instanceof EnvironmentError) fail(`${e.message}（读取设备来源时失败）`, 6); throw e; }
  }

  const h = await startHarness();
  // 首次保存返回可重试错误，其余文件正常提交。夹具仅作用于该运行器的临时服务。
  const commit = h.storage.commit.bind(h.storage);
  let interrupted = false;
  h.storage.commit = async (...args) => {
    if (!interrupted) { interrupted = true; throw new Error('fixture: interrupted save'); }
    return commit(...args);
  };
  let exitCode = 0;
  try {
    // ---------- 夹具（createdAt 逐秒递增，列表顺序稳定）----------
    const base = Date.now() - 26 * 3600_000;
    const P = await seedFamily(h, {
      displayName: '分页家庭', members: [{ name: 'and-member', role: 'member' }],
      patients: Array.from({ length: 25 }, (_, i) => ({ displayName: `种子患者${String(i + 1).padStart(2, '0')}`, birthDate: i % 2 ? `2016-0${(i % 9) + 1}-1${i % 9}` : null, createdAt: new Date(base + i * 1000) })),
    });
    const A = await seedFamily(h, { displayName: '甲家庭', members: [{ name: 'and-member', role: 'member' }], patients: [{ displayName: '甲家患者' }] });
    const B = await seedFamily(h, { displayName: '乙家庭', members: [{ name: 'and-outsider', role: 'admin' }], patients: [{ displayName: '乙家患者' }] });
    h.account('and-revoked');
    await h.ensureAccounts();
    // 排练与真机不同：排练里用例与服务在同一台机器的 JVM 里，端口直接可达（每次随机，避免撞上已占用的 3000）
    const listenPort = rehearse ? 0 : port;
    await h.app.listen({ host: '127.0.0.1', port: listenPort });
    const address = h.app.server.address();
    const apiUrl = rehearse && typeof address === 'object' && address ? `http://127.0.0.1:${address.port}` : `http://127.0.0.1:${port}`;
    const runnerArgs = {
      apiUrl,
      reportJpeg: readFileSync(join(here, "api/src/test/resources/report.jpg")).toString("base64"),
      reportWebp: readFileSync(join(here, "api/src/test/resources/report.webp")).toString("base64"),
      reportPdf: readFileSync(join(here, "api/src/test/resources/report-2p.pdf")).toString("base64"),
      fontScale: String(FONT_SCALE),
      talkback: String(TALKBACK_ON),
      'token.and-member': h.token('and-member'),
      'family.P': P.familyId, 'family.A': A.familyId, 'family.B': B.familyId,
      'patient.inB': B.patientIds[0], 'patient.a': A.patientIds[0], 'patient.p2': P.patientIds[1], 'patient.p1': P.patientIds[0],
    };
    const before = await counts(h);
    log(`[api] 服务监听 ${apiUrl}；夹具 P=25 名患者（createdAt 稳定排序）、A、B；基线 ${JSON.stringify(before)}`);

    // ---------- 设备现场：字体缩放 / TalkBack / 端口反向映射 ----------
    await device.apply();

    // ---------- Gradle ----------
    // 真机：构建并安装调试包与测试包，运行 connectedDebugAndroidTest；排练：同一份用例在 :app 的 JVM 单测里跑
    const gradleArgs = rehearse
      ? [':app:testDebugUnitTest', '--tests', 'app.familyhealth.device.Slice001DeviceTest', '--tests', 'app.familyhealth.device.Slice002DeviceTest', '--tests', 'app.familyhealth.device.Slice006DeviceTest', '--console=plain', '--no-daemon', `-PfhArgs=${JSON.stringify(runnerArgs)}`]
      : [':test-device:connectedDebugAndroidTest', '--console=plain', '--no-daemon'];
    if (!rehearse) for (const [k, v] of Object.entries(runnerArgs)) gradleArgs.push(`-Pandroid.testInstrumentationRunnerArguments.${k}=${v}`);
    // Robolectric 运行时要下载 android-all：仓库地址属环境级配置（镜像不进仓库），由 FH_ROBOLECTRIC_REPO 传入
    if (rehearse && process.env.FH_ROBOLECTRIC_REPO) gradleArgs.push(`-ProbolectricRepoUrl=${process.env.FH_ROBOLECTRIC_REPO}`);
    log(`[gradle] ${gradleArgs.filter(value => !value.startsWith('-P')).join(' ')}`);
    // 只统计本次运行产生的结果文件：先清掉历史结果，再按修改时间过滤，重复运行不会混入旧结果
    rmSync(resultsRoot, { recursive: true, force: true });
    const startedAt = Date.now();
    const gradleCode = await run(gradleBin, gradleArgs, { cwd: androidDir, env: process.env });
    // Gradle 的退出码不直接外传（构建失败、安装失败与用例失败都是 1，分不清）：退出码一律按下面的结果分类，原始码只留在这一行日志里
    log(`[gradle] exit ${gradleCode}`);

    // ---------- 结果 ----------
    const files = listXmlFiles(resultsRoot).filter((f) => statSync(f).mtimeMs >= startedAt);
    const agg = files.map(parseJUnitXml).reduce((a, r) => ({
      tests: a.tests + r.tests, failures: a.failures + r.failures, skipped: a.skipped + r.skipped, failureMessages: [...a.failureMessages, ...r.failureMessages],
    }), { tests: 0, failures: 0, skipped: 0, failureMessages: [] });
    log(`[junit] ${label}（${mode}）: ${agg.tests} 个用例，失败 ${agg.failures}，跳过 ${agg.skipped}（${files.length} 个结果文件）`);
    agg.failureMessages.forEach((m) => log(`[junit]   ✗ ${m}`));
    // 退出码取命中的最严重一档（见 EXIT_ORDER），每一档各打一行日志
    const problems = [];
    if (agg.tests === 0) { log('[junit] ✗ 结果缺失'); problems.push(2); }
    if (agg.skipped) { log('[junit] ✗ 存在跳过的用例'); problems.push(3); }
    if (agg.failures) problems.push(4);
    // 结果齐全且没有失败，Gradle 却非零退出：不能算通过，按失败处理
    if (gradleCode !== 0 && problems.length === 0) { log(`[gradle] ✗ Gradle 退出码 ${gradleCode}，但结果里没有失败——按失败处理`); problems.push(4); }

    const snapshots = (await h.pool.query('select status, version from documents order by version')).rows;
    const sessions = (await h.pool.query('select status from upload_sessions')).rows;
    const observations = (await h.pool.query('select status, count(*)::int as n from observations group by status order by status')).rows;
    if (sessions.length !== 6 || sessions.some(row => row.status !== 'saved') ||
        snapshots.length !== 6 || snapshots.some(row => row.status !== 'active') ||
        snapshots.map((r) => r.version).join(',') !== '1,1,2,2,3,5' ||
        observations.length !== 2 || observations[0].status !== 'confirmed' || observations[0].n !== 8 ||
        observations[1].status !== 'dismissed' || observations[1].n !== 1) {
      log(`[db] 批量归档、重试、回收站或核对的最终状态与预期不符：sessions=${JSON.stringify(sessions)} documents=${JSON.stringify(snapshots)} observations=${JSON.stringify(observations)}`);
      problems.push(5);
    }
    const after = await counts(h);
    const delta = Object.fromEntries(Object.keys(EXPECTED).map((k) => [k, after[k] - before[k]]));
    log(`[db] 写入增量 ${JSON.stringify(delta)}，期望 ${JSON.stringify(EXPECTED)}`);
    const mismatch = Object.keys(EXPECTED).filter((k) => delta[k] !== EXPECTED[k]);
    if (mismatch.length) { log(`[db] ✗ 写入量不符：${mismatch.join(', ')}（404/401 路径不得产生写入）`); problems.push(5); }
    exitCode = exitCode || EXIT_ORDER.find((c) => problems.includes(c)) || 0;
    const summary = {
      kind: rehearse ? 'rehearsal' : 'device',
      mode, fontScale: FONT_SCALE, talkback: TALKBACK_ON,
      git: gitHead(), ...device.describe(), results: agg, delta,
      timestamp: new Date().toISOString(),
    };
    mkdirSync(join(here, 'device/build/reports'), { recursive: true });
    writeFileSync(join(here, `device/build/reports/${summary.kind}-${mode}.json`), JSON.stringify(summary, null, 2));
    log(exitCode === 0 ? 'RESULT PASS' : `RESULT FAIL (${exitCode})`);
    if (!rehearse && !uninstallAfter) log(`[adb] 调试包保留在设备上（${installedPackages.join('、')}），可手工复查读屏；不需要时：adb uninstall ${installedPackages[0]} && adb uninstall ${installedPackages[1]}`);
  } catch (e) {
    if (e instanceof EnvironmentError) { log(`✗ ${e.message}`); exitCode = exitCode || 6; } else throw e;
  } finally {
    device.restore();
    await h.stop();
  }
  process.exit(exitCode);
}

main().catch((e) => { console.error(e); process.exit(1); });
