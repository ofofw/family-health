import importlib.util
import re
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('checker', SOURCE / 'tools/check_specs.py')
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


class SpecificationChecks(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        shutil.copytree(SOURCE / 'specs', self.root / 'specs')
        shutil.copy2(SOURCE / 'AGENTS.md', self.root / 'AGENTS.md')
        shutil.copytree(SOURCE / 'tools', self.root / 'tools', ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copytree(SOURCE / 'reviews', self.root / 'reviews')
        # 已完成任务把证据绑定到其 allowed_paths 范围内的代码快照：夹具必须带上真实证据与源码（node_modules/dist 不进摘要，复制时忽略）
        for folder in ('evidence', 'services', 'tests', 'apps', 'scripts'):
            if (SOURCE / folder).exists():
                shutil.copytree(SOURCE / folder, self.root / folder, ignore=shutil.ignore_patterns('node_modules', 'dist', '.data'))
        for extra in SOURCE.glob('*'):
            if extra.is_file() and extra.name != 'AGENTS.md' and not extra.name.startswith('.'):
                shutil.copy2(extra, self.root / extra.name)

    def change(self, name, update):
        p = self.root / name
        value = json.loads(p.read_text())
        update(value)
        p.write_text(json.dumps(value, ensure_ascii=False))

    def reject(self, fragment):
        errors = checker.validate(self.root)
        self.assertTrue(any(fragment in e for e in errors), errors)

    def test_baseline(self):
        self.assertEqual(checker.validate(self.root), [])

    def test_task_status_evidence_note_change_keeps_digest_and_review(self):
        before, before_defs = checker.spec_digest(self.root), checker.task_definitions_digest(self.root)
        # 夹具自带真实运行态：其余任务不论当前状态都可能（间接）依赖 tasks[0]，一律退回 planned，使断言只取决于本测试的改动
        self.change('specs/tasks.json', lambda d: (d['tasks'][0].update(status='planned', note='changed', evidence=[{'id':'EV-X','layer':'contract','cases':[]}] ),
                                                   [t.update(status='planned') for t in d['tasks'][1:]]))
        self.assertEqual(checker.spec_digest(self.root), before)
        self.assertEqual(checker.task_definitions_digest(self.root), before_defs)
        self.assertEqual(checker.validate(self.root), [])

    def test_task_definition_weakening_invalidates_review(self):
        # IR3-01：排除运行态后，任务定义弱化不得静默通过（就绪审查须过期）。
        baseline_errors = checker.validate(self.root)
        for field, value in [('cases', ['AC-001']), ('required_evidence', ['independent_review']),
                             ('allowed_paths', ['services/']), ('depends_on', ['TASK-002']), ('blocking_decisions', ['DEC-003'])]:
            with self.subTest(field=field):
                before = json.loads((self.root / 'specs/tasks.json').read_text())
                self.change('specs/tasks.json', lambda d: d['tasks'][0].update({field: value}))
                self.reject('任务定义已变化')
                (self.root / 'specs/tasks.json').write_text(json.dumps(before, ensure_ascii=False))
        self.assertEqual(checker.validate(self.root), baseline_errors)

    def test_operational_state_cannot_hide_semantic_spec(self):
        self.change('specs/snapshot-inputs.json', lambda d: d.update(operational_state=['specs/acceptance.json']))
        self.reject('运行态清单')

    def test_operational_state_is_required(self):
        self.change('specs/snapshot-inputs.json', lambda d: d.pop('operational_state'))
        self.reject('运行态清单')

    def test_acceptance_change_invalidates_review(self):
        self.change('specs/acceptance.json', lambda d: d['cases'][0].update(title='changed'))
        self.reject('ready审查缺失或过期')

    def test_dangling_requirement(self):
        self.change('specs/acceptance.json', lambda d: d['cases'][0]['requirements'].append('RQ-999'))
        self.reject('未知引用 RQ-999')

    def test_duplicate_id(self):
        self.change('specs/requirements.json', lambda d: d['requirements'].append(d['requirements'][0]))
        self.reject('重复 ID')

    def test_missing_coverage(self):
        def edit(d):
            for c in d['cases']:
                c['requirements'] = [r for r in c['requirements'] if r != 'RQ-014']
        self.change('specs/acceptance.json', edit)
        self.reject('RQ-014 缺验收映射')

    def test_broken_openapi_reference(self):
        self.change('specs/contracts/openapi.json', lambda d: d['components']['schemas']['Patient'].update({'$ref':'#/missing'}))
        self.reject('断开的契约引用')

    def test_anonymous_operation(self):
        self.change('specs/contracts/openapi.json', lambda d: d['paths']['/families']['post'].update({'security':[]}))
        self.reject('意外允许匿名')

    def test_idempotency_exemption_is_narrow(self):
        # CHG-011：豁免清单只放行显式匿名、写明理由、仍声明凭证或资格被拒与限流的入口；其余 POST 仍须带幂等键。
        login = lambda d: d['paths']['/accounts/login']['post']
        exempt = lambda entries: self.change('specs/contracts/openapi.json', lambda d: d['x-idempotency'].update({'exempt': entries}))
        exempt([{'operationId': 'registerAccount', 'reason': '手机号是天然唯一键'}])
        self.reject('login 缺幂等键')
        exempt([{'operationId': 'login', 'reason': '没有已认证账号'}])
        self.change('specs/contracts/openapi.json', lambda d: login(d).update({'security': [{'bearerAuth': []}]}))
        self.reject('login 幂等豁免只允许显式匿名入口')
        self.change('specs/contracts/openapi.json', lambda d: login(d).update({'security': [{}]}))
        self.change('specs/contracts/openapi.json', lambda d: login(d)['responses'].pop('429'))
        self.reject('login 缺必要响应')
        exempt([{'operationId': 'login', 'reason': ' '}])
        self.reject('login 幂等豁免缺理由')
        exempt([{'operationId': 'nope', 'reason': 'x'}])
        self.reject('幂等豁免清单引用了不存在的操作: nope')

    def test_security_shape_is_pinned(self):
        # security 只接受两种形状：恰为全局认证要求，或恰为 [{}]（显式匿名）。OR 写法在服务端不会被当成匿名入口、空数组继承全局声明，
        # 都会让匿名判定与豁免登记脱节：无论操作是否在豁免清单里都拒绝。
        login = lambda d: d['paths']['/accounts/login']['post']
        create = lambda d: d['paths']['/families']['post']
        shapes = [[{'bearerAuth': []}, {}], [{}, {'bearerAuth': []}], [{}, {}], []]
        for shape in shapes:
            self.change('specs/contracts/openapi.json', lambda d, s=shape: login(d).update({'security': s}))
            self.reject('login security 只能是全局认证要求或 [{}]')
            self.change('specs/contracts/openapi.json', lambda d, s=shape: create(d).update({'security': s}))
            self.reject('createFamily security 只能是全局认证要求或 [{}]')
        self.change('specs/contracts/openapi.json', lambda d: create(d).update({'security': [{'bearerAuth': []}]}))
        self.assertFalse(any('createFamily' in e for e in checker.validate(self.root)))

    def test_authenticated_operations_declare_forbidden(self):
        # 须改密账号的会话除 getCurrentAccount / changePassword / logout 外都会被 403 PASSWORD_CHANGE_REQUIRED 拦下：
        # 其余每个已认证操作都必须声明 403，否则服务端会返回契约外状态码（成员管理操作本来就为 FORBIDDEN 声明了 403）。
        for path, method, oid in [('/families/{familyId}/patients', 'get', 'listPatients'), ('/families', 'post', 'createFamily'),
                                  ('/families/{familyId}/members', 'post', 'addMember')]:
            self.change('specs/contracts/openapi.json', lambda d, p=path, m=method: d['paths'][p][m]['responses'].pop('403'))
            self.reject(f'{oid} 缺必要响应')
        # 放行的三个入口不要求 403（它们在须改密期间可用，也不是管理员专属）；匿名入口同样不要求。
        for path, oid in [('/accounts/current', 'getCurrentAccount'), ('/accounts/password', 'changePassword'), ('/accounts/session', 'logout'), ('/accounts/login', 'login')]:
            self.change('specs/contracts/openapi.json', lambda d, p=path: [op['responses'].pop('403', None) for op in d['paths'][p].values()])
            self.assertFalse(any(oid in e and '缺必要响应' in e for e in checker.validate(self.root)))
        self.change('specs/contracts/openapi.json', lambda d: d['paths']['/accounts/current']['get'].update({'operationId': 'whoAmI'}))
        self.reject('须改密放行清单引用了不存在的操作: getCurrentAccount')

    def test_anonymous_entry_is_post_only(self):
        self.change('specs/contracts/openapi.json', lambda d: d['paths']['/accounts/current']['get'].update({'security': [{}]}))
        self.reject('getCurrentAccount 匿名入口只能是 POST')

    def test_anonymous_post_must_be_listed(self):
        # 匿名 POST 未登记豁免时仍按普通 POST 检查幂等键；登记后按匿名入口的必要响应检查（注册须声明 403 与 429，不要求 401/404/409）。
        register = lambda d: d['paths']['/accounts/register']['post']
        self.change('specs/contracts/openapi.json', lambda d: d['x-idempotency']['exempt'].pop())
        self.reject('registerAccount 匿名入口必须登记幂等豁免')
        self.change('specs/contracts/openapi.json', lambda d: d['x-idempotency']['exempt'].append({'operationId': 'registerAccount', 'reason': '手机号是天然唯一键'}))
        self.assertFalse(any('registerAccount' in e for e in checker.validate(self.root)))
        self.change('specs/contracts/openapi.json', lambda d: register(d)['responses'].pop('429'))
        self.reject('registerAccount 缺必要响应')
        self.change('specs/contracts/openapi.json', lambda d: register(d)['responses'].update({'429': {'$ref': '#/components/responses/RateLimited'}}))
        self.change('specs/contracts/openapi.json', lambda d: register(d)['responses'].pop('403'))
        self.reject('registerAccount 缺必要响应')

    def test_oneof_example_must_match_one_branch(self):
        # oneOf 示例逐分支校验：既不是成员（没有 accountId）也不是待注册项（status 不是 pending）的条目必须被拒；合法示例照常通过。
        items = lambda d: d['components']['schemas']['MemberList']['examples'][0]['items']
        invite = lambda d: items(d)[2]
        self.change('specs/contracts/openapi.json', lambda d: invite(d).update({'status': 'active'}))
        self.reject('MemberList.items[] 示例不符合 oneOf 的任何分支')
        self.change('specs/contracts/openapi.json', lambda d: invite(d).update({'status': 'pending', 'phone': '139'}))
        self.reject('MemberList.items[].phone 示例pattern不符')
        self.change('specs/contracts/openapi.json', lambda d: invite(d).update({'phone': '13911112222'}))
        self.assertFalse(any('MemberList' in e for e in checker.validate(self.root)))
        self.change('specs/contracts/openapi.json', lambda d: items(d).__setitem__(2, {'accountId': '78c4b180-3d77-4287-b2c8-18c065736149', 'phone': '13911112222',
                                                                                'displayName': '奶奶', 'role': 'member', 'status': 'active', 'joinedAt': '2026-12-21T04:20:00Z'}))
        self.assertFalse(any('MemberList' in e for e in checker.validate(self.root)))
        # 成员列表里不能同一个账号既是管理员又是成员（INV-013）：同 accountId 的两条成员条目由就绪审查核对，检查器不声称验证。

    def test_invalid_example(self):
        self.change('specs/contracts/openapi.json', lambda d: d['components']['schemas']['PatientCreate']['examples'].append({'displayName':'小禾','birthDate':'2026-02-30'}))
        self.reject('示例format不符')

    def test_task_cannot_start_with_open_decision(self):
        # 自包含：不依赖真实工作区中哪个决策恰好是 open。
        self.change('specs/tasks.json', lambda d: d['tasks'][0].update({'status': 'in_progress', 'blocking_decisions': ['DEC-001']}))
        self.change('specs/decisions.json', lambda d: d['decisions'][0].update({'status': 'open'}))
        self.reject('依赖未决决策')

    def test_done_without_evidence(self):
        self.change('specs/tasks.json', lambda d: d['tasks'][0].update({'status':'done','evidence':[]}))
        self.reject('缺必要证据层')

    def test_cannot_delete_done_gates(self):
        self.change('specs/tasks.json', lambda d: d['tasks'][0].update({'required_evidence':[], 'cases':[]}))
        self.reject('缺运行及独立审查门槛')

    def test_ready_without_review(self):
        self.change('specs/slices.json', lambda d: d['slices'][0].update({'status':'ready','review':None}))
        self.reject('ready缺独立语义审查')

    def test_verified_case_without_runtime_evidence(self):
        self.change('specs/acceptance.json', lambda d: d['cases'][0].update({'status':'verified'}))
        self.reject('无真实验证证据')

    def test_stale_evidence_rejected(self):
        evidence = self.root / 'evidence'
        evidence.mkdir(exist_ok=True)
        (evidence / 'run.log').write_text('Example output for checker fault injection, not a product run.')
        (evidence / 'old.json').write_text(json.dumps({'id':'EV-001','layer':'integration','task':'TASK-001',
            'spec_digest':'old','code_digest':'old','cases':['AC-001'],'command':'example',
            'exit_code':0,'output_path':'evidence/run.log','timestamp':'2026-12-01T00:00:00Z','environment':'fault-injection'}))
        self.change('specs/tasks.json', lambda d: d['tasks'][0].update({'status':'done','evidence':['evidence/old.json']}))
        self.reject('证据规约快照过期')

    def test_hash_changes_when_contract_changes(self):
        before = checker.spec_digest(self.root)
        self.change('specs/contracts/openapi.json', lambda d: d['info'].update({'version':'0.2.0'}))
        self.assertNotEqual(before, checker.spec_digest(self.root))

    def ready_review(self, findings=None, slice_id='SLC-001'):
        self.change('specs/slices.json', lambda d: d['slices'][0].update({'status':'ready','review':'reviews/test.json'}))
        (self.root / 'reviews').mkdir(exist_ok=True)
        sl = json.loads((self.root / 'specs/slices.json').read_text())['slices'][0]
        (self.root / 'reviews/test.json').write_text(json.dumps({'slice':slice_id,'verdict':'ready',
            'reviewer':'test reviewer','spec_digest':checker.spec_digest(self.root),
            'task_definitions_digest':checker.task_definitions_digest(self.root),'findings':findings or [],
            'scope':{'operations':sl['operations'],'invariants':sl['invariants']}}))

    def test_open_blocker_with_correct_hash(self):
        self.ready_review([{'id':'F1','blocking':True,'status':'open'}])
        self.reject('仍有未解决的阻断审查项')

    def test_borrowed_review(self):
        self.ready_review(slice_id='SLC-002')
        self.reject('借用其他切片审查')

    def test_task_dependency_blocks_start(self):
        # 夹具自带真实运行态；先把前置任务退回未完成，再验证阻断不受真实状态影响
        self.change('specs/tasks.json', lambda d: (d['tasks'][0].update({'status':'in_progress','evidence':[]}), d['tasks'][1].update({'status':'in_progress'})))
        self.reject('前置任务未完成')

    def test_dependency_cycle(self):
        self.change('specs/tasks.json', lambda d: d['tasks'][0].update({'depends_on':['TASK-002']}))
        self.reject('任务依赖成环')

    def test_root_lock_and_script_change_code_hash(self):
        (self.root / 'services').mkdir(exist_ok=True)
        (self.root / 'services/main.txt').write_text('test fixture')
        lock = self.root / 'package-lock.json'
        lock.write_text('version A')
        a = checker.code_digest(self.root)
        lock.write_text('version B')
        b = checker.code_digest(self.root)
        self.assertNotEqual(a, b)
        (self.root / 'scripts').mkdir(exist_ok=True)
        (self.root / 'scripts/check.sh').write_text('exit 1')
        self.assertNotEqual(b, checker.code_digest(self.root))

    def test_scoped_code_digest_ignores_other_paths(self):
        (self.root / 'services/api').mkdir(parents=True, exist_ok=True); (self.root / 'services/api/a.ts').write_text('a')
        (self.root / 'tests/integration').mkdir(parents=True, exist_ok=True); (self.root / 'tests/integration/t.mjs').write_text('t')
        (self.root / 'apps/android').mkdir(parents=True, exist_ok=True); (self.root / 'apps/android/B.kt').write_text('b')
        scope = ['services/api/', 'tests/integration/']
        before = checker.code_digest(self.root, scope)
        (self.root / 'apps/android/B.kt').write_text('b2'); (self.root / 'package-lock.json').write_text('root change')
        self.assertEqual(checker.code_digest(self.root, scope), before, '范围外变化不作废')
        (self.root / 'services/api/a.ts').write_text('a2')
        self.assertNotEqual(checker.code_digest(self.root, scope), before, '范围内变化必须作废')
        self.assertIsNone(checker.code_digest(self.root, ['apps/nothing/']), '范围内无文件不能支撑完成')
        self.assertNotEqual(checker.code_digest(self.root, scope), checker.code_digest(self.root), '范围摘要与全量摘要不同')

    def test_done_evidence_binds_task_scope(self):
        (self.root / 'services/api').mkdir(parents=True, exist_ok=True); (self.root / 'services/api/a.ts').write_text('a')
        (self.root / 'tests/integration').mkdir(parents=True, exist_ok=True); (self.root / 'tests/integration/t.mjs').write_text('t')
        evidence = self.root / 'evidence'; evidence.mkdir(exist_ok=True)
        (evidence / 'run.log').write_text('Fault-injection fixture output, not a product run.')
        spec, code = checker.spec_digest(self.root), checker.code_digest(self.root, ['services/api/', 'tests/integration/'])
        def rec(layer, extra=None):
            d = {'id': 'EV-' + layer, 'layer': layer, 'task': 'TASK-001', 'spec_digest': spec, 'code_digest': code, 'cases': ['AC-001'], 'command': 'example',
                 'exit_code': 0, 'output_path': 'evidence/run.log', 'timestamp': '2026-12-01T00:00:00Z', 'environment': 'fault-injection'}
            if extra: d.update(extra)
            return d
        (evidence / 'i.json').write_text(json.dumps(rec('integration')))
        (evidence / 'r.json').write_text(json.dumps(rec('independent_review', {'reviewer': 'fixture', 'findings': []})))
        self.change('specs/tasks.json', lambda d: d['tasks'][0].update({'status': 'done', 'evidence': ['evidence/i.json', 'evidence/r.json']}))
        self.assertFalse(any(e.startswith('TASK-001') and '缺当前代码证据' in e for e in checker.validate(self.root)))
        (self.root / 'apps/android').mkdir(parents=True, exist_ok=True); (self.root / 'apps/android/B.kt').write_text('b')
        self.assertFalse(any(e.startswith('TASK-001') and '缺当前代码证据' in e for e in checker.validate(self.root)), '范围外文件不应作废证据')
        (self.root / 'services/api/a.ts').write_text('a2')
        self.reject('缺当前代码证据')
        (evidence / 'i.json').write_text(json.dumps(rec('integration', {'task': 'TASK-999'})))
        self.reject('证据未归属已知任务')

    def outside(self):
        # 仓库之外的可写目录：符号链接攻击的目标位置
        path = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, path, True)
        return path

    def test_symlink_replacing_scoped_file_cannot_escape(self):
        # IR4-03 f2：范围内真实源文件换成指向范围外的链接——不得因 resolve() 逃出范围摘要而静默放行
        outside = self.outside()
        target = root = self.root / 'services/api/src/auth.ts'
        original = target.read_bytes()
        (outside / 'auth.ts').write_bytes(original)
        target.unlink(); os.symlink(outside / 'auth.ts', target)
        self.assertIsNone(checker.code_digest(self.root, ['services/api/', 'tests/integration/']))
        self.reject('符号链接'); self.reject('缺当前代码证据')
        (outside / 'auth.ts').write_bytes(original + b'\n// escaped change\n')
        self.assertIsNone(checker.code_digest(self.root, ['services/api/', 'tests/integration/']), '重绑后改目标内容也不得放行')
        cli = subprocess.run([sys.executable, str(self.root / 'tools/check_specs.py'), '--root', str(self.root), '--code-digest', 'TASK-001'], capture_output=True, text=True)
        self.assertEqual((cli.returncode, cli.stdout), (2, '')); self.assertIn('符号链接', cli.stderr)

    def test_symlink_added_or_directory_link_rejected_globally(self):
        # IR4-03 f1/f3：范围内新增链接、整个目录换成链接（文件从清单消失后不再被追踪）；范围外的链接同样拒绝
        outside = self.outside()
        (outside / 'x.kt').write_text('x')
        (self.root / 'apps/android').mkdir(parents=True, exist_ok=True); os.symlink(outside / 'x.kt', self.root / 'apps/android/Link.kt')
        self.reject('apps/android/Link.kt'); self.assertIsNone(checker.code_digest(self.root))
        (self.root / 'apps/android/Link.kt').unlink()
        shutil.move(self.root / 'services/api/src/db', outside / 'db'); os.symlink(outside / 'db', self.root / 'services/api/src/db')
        self.reject('services/api/src/db'); self.reject('缺当前代码证据')
        (self.root / 'services/api/src/db').unlink(); shutil.move(outside / 'db', self.root / 'services/api/src/db')
        os.symlink(outside / 'nothing', self.root / 'package.json')  # 悬空链接（include 的根级文件）
        self.reject('package.json')

    def test_symlinks_inside_excluded_components_ignored(self):
        # node_modules 等被排除组件内部（含组件本身是指向别处的链接）不进代码清单，也不算逃逸
        outside = self.outside()
        (outside / 'pkg').mkdir(); (outside / 'bin').mkdir()
        os.symlink(outside / 'pkg', outside / 'bin' / 'pkg')
        os.symlink(outside, self.root / 'services/api/node_modules')
        before = checker.code_digest(self.root, ['services/api/', 'tests/integration/'])
        self.assertEqual(checker.code_symlinks(self.root), set())
        self.assertEqual(checker.code_digest(self.root, ['services/api/', 'tests/integration/']), before)

    def test_tasks_json_structure_is_pinned(self):
        # IR3-05：未知键对摘要不可见，不得携带未申报内容；缺定义字段同样响亮失败
        original = (self.root / 'specs/tasks.json').read_text()
        def restore(): (self.root / 'specs/tasks.json').write_text(original)
        self.change('specs/tasks.json', lambda d: d['tasks'][0].update(hidden='unreviewed')); self.reject('TASK-001 任务对象含未知键'); restore()
        self.change('specs/tasks.json', lambda d: d.update(extra={'anything': 1})); self.reject('顶层只能含 tasks'); restore()
        self.change('specs/tasks.json', lambda d: d['tasks'][1].pop('title')); self.reject('TASK-002 缺任务定义字段'); restore()
        for text in ('[]', '{}', '{"tasks": {}}', '{"tasks": [1]}', 'not json'):
            with self.subTest(text=text):
                (self.root / 'specs/tasks.json').write_text(text)
                self.assertTrue(checker.validate(self.root), '必须返回错误而非抛出异常')
                cli = subprocess.run([sys.executable, str(self.root / 'tools/check_specs.py'), '--root', str(self.root)], capture_output=True, text=True)
                self.assertEqual(cli.returncode, 1); self.assertNotIn('Traceback', cli.stderr); self.assertIn('FAIL:', cli.stdout)
        restore()

    def test_check_tool_change_spec_hash(self):
        (self.root / 'tools').mkdir(exist_ok=True)
        tool = self.root / 'tools/check.py'
        tool.write_text('version A')
        before = checker.spec_digest(self.root)
        tool.write_text('version B')
        self.assertNotEqual(before, checker.spec_digest(self.root))

    def test_snapshot_cannot_drop_source_inputs(self):
        self.change('specs/snapshot-inputs.json', lambda d: d['implementation'].update({'include':['*']}))
        self.reject('快照遗漏构建或执行依赖')

    def test_in_progress_evidence_must_be_fresh(self):
        # in_progress 任务挂上的证据可以缺层，但过期或借用必须响亮失败
        self.change('specs/tasks.json', lambda d: d['tasks'][1].update(evidence=['evidence/old.json']))
        evidence = self.root / 'evidence'
        (evidence / 'run.log').write_text('Example output for checker fault injection, not a product run.')
        (evidence / 'old.json').write_text(json.dumps({'id':'EV-001','layer':'integration','task':'TASK-001',
            'spec_digest':'old','code_digest':'old','cases':['AC-001'],'command':'example',
            'exit_code':0,'output_path':'evidence/run.log','timestamp':'2026-12-01T00:00:00Z','environment':'fault-injection'}))
        self.reject('TASK-002 证据规约快照过期'); self.reject('TASK-002 借用其他任务证据')

    def test_cli_digest_paths_fail_loudly_on_broken_inputs(self):
        # IR5-01/02：摘要路径不在守卫内时输出 Traceback；畸形 tasks.json 下 --task-digest 曾输出过滤后的摘要
        cli = lambda *a: subprocess.run([sys.executable, str(self.root / 'tools/check_specs.py'), '--root', str(self.root), *a], capture_output=True, text=True)
        original = (self.root / 'specs/tasks.json').read_text()
        for text in ('[]', '{}', '{"tasks": {}}', '{"tasks": [1]}', 'not json', '{"tasks": [{"id": "TASK-001", "hidden": 1}]}'):
            with self.subTest(text=text):
                (self.root / 'specs/tasks.json').write_text(text)
                for args in (('--task-digest',), ('--code-digest', 'TASK-001')):
                    r = cli(*args)
                    self.assertEqual(r.returncode, 1, r.stdout + r.stderr); self.assertNotIn('Traceback', r.stderr); self.assertIn('FAIL:', r.stdout); self.assertNotRegex(r.stdout, r'^[0-9a-f]{64}$', re.M)
        (self.root / 'specs/tasks.json').write_text(original)
        (self.root / 'specs/snapshot-inputs.json').write_text('not json')
        r = cli('--digest')
        self.assertEqual((r.returncode, 'Traceback' in r.stderr, 'FAIL:' in r.stdout), (1, False, True))

    def test_symlink_inside_excluded_name_directory_is_reported(self):
        # IR5-03：目录名命中排除名（notes.md/）时其内部文件仍入清单，因此其中的链接同样不可信
        outside = self.outside(); (outside / 'x.ts').write_text('x')
        (self.root / 'services/api/notes.md').mkdir(parents=True)
        (self.root / 'services/api/notes.md/Link.ts').symlink_to(outside / 'x.ts')
        self.assertIn(self.root / 'services/api/notes.md/Link.ts', checker.code_symlinks(self.root))
        self.assertIsNone(checker.code_digest(self.root))
        (self.root / 'services/api/notes.md/Link.ts').unlink()
        self.assertEqual(checker.code_symlinks(self.root), set())

    def test_local_build_products_do_not_change_code_digest(self):
        # TASK-002 审查盲区：.kotlin/ 与 local.properties 是本地产物，同一提交在跑过构建的克隆里算出不同摘要
        before = checker.code_digest(self.root)
        (self.root / 'apps/android/.kotlin/errors').mkdir(parents=True); (self.root / 'apps/android/.kotlin/errors/x.log').write_text('log')
        (self.root / 'apps/android/local.properties').write_text('sdk.dir=/tmp')
        self.assertEqual(checker.code_digest(self.root), before)
        (self.root / 'apps/android/proguard-rules.pro').write_text('# real source')
        self.assertNotEqual(checker.code_digest(self.root), before)


if __name__ == '__main__':
    unittest.main()
