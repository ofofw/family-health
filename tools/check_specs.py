#!/usr/bin/env python3
"""Local SDD consistency checks, not a full OpenAPI validator or product test."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import uuid

ROOT = Path(__file__).resolve().parents[1]
LAYERS = {'spec_check', 'contract', 'integration', 'device', 'independent_review'}
# 运行态文件：只保存任务状态、证据引用与备注，不进入规约摘要，因此状态流转不作废就绪审查。
# 只允许且必须是这一项，防止把语义规约伪装成运行态来逃避审查。
OPERATIONAL_STATE = ['specs/tasks.json']
# 运行态文件里的任务定义字段（语义内容）另行汇总为 task_definitions_digest，由切片就绪审查记录绑定：
# 定义一旦弱化（缩 cases、删 depends_on/证据层、改范围）就绪审查即过期，不会静默通过。
TASK_DEFINITION_FIELDS = ('title', 'slice', 'requirements', 'cases', 'allowed_paths', 'required_evidence', 'depends_on', 'blocking_decisions')
# 运行态文件的结构同样固定：顶层只能有 tasks，任务对象只能是定义字段 + id + status/evidence/note。
# 未知键对两个摘要都不可见，可能携带未申报内容，因此响亮失败（IR3-05）。
TASK_KEYS = {'id', 'status', 'evidence', 'note', *TASK_DEFINITION_FIELDS}


def digest(root, paths):
    h = hashlib.sha256()
    for p in sorted(paths):
        h.update(p.relative_to(root).as_posix().encode() + b'\0' + p.read_bytes() + b'\0')
    return h.hexdigest()


def spec_digest(root):
    config = json.loads((root / 'specs/snapshot-inputs.json').read_text())
    files = {p for pattern in config['specification'] for p in (root.glob(pattern+'/*') if pattern.endswith('/**') else root.glob(pattern)) if p.is_file()}
    files -= {root / name for name in config.get('operational_state', []) if (root / name).is_file()}
    return digest(root, files)


def task_definitions_digest(root):
    tasks = json.loads((root / 'specs/tasks.json').read_text())['tasks']
    defs = {t['id']: {k: t.get(k) for k in TASK_DEFINITION_FIELDS} for t in tasks if isinstance(t, dict) and isinstance(t.get('id'), str)}
    return hashlib.sha256(json.dumps(defs, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def tasks_shape_errors(root):
    """specs/tasks.json 的结构问题（供只读摘要路径使用：结构非法时不输出摘要，而是 FAIL）。"""
    try:
        doc = json.loads((root / 'specs/tasks.json').read_text())
    except (OSError, ValueError) as e:
        return [f'specs/tasks.json 不可读: {e}']
    if not isinstance(doc, dict) or set(doc) != {'tasks'} or not isinstance(doc['tasks'], list):
        return ['specs/tasks.json 顶层只能含 tasks']
    errors = []
    for row in doc['tasks']:
        if not isinstance(row, dict) or not isinstance(row.get('id'), str) or not re.fullmatch(r'TASK-\d{3}', row['id']):
            errors.append('tasks 清单结构非法（必须是带 TASK-nnn 编号的对象数组）')
        elif not set(row) <= TASK_KEYS:
            errors.append(f'{row["id"]} 任务对象含未知键 {sorted(set(row) - TASK_KEYS)}')
    return errors


def code_files(root):
    """代码清单（snapshot-inputs.implementation）：实现证据可能覆盖的全部文件。"""
    config = json.loads((root / 'specs/snapshot-inputs.json').read_text())['implementation']
    sources = [p for folder in config['required_source_roots'] for p in (root / folder).rglob('*')
               if p.is_file() and not (set(p.relative_to(root).parts) & set(config['exclude_components']))]
    if not sources:
        return set()
    files = {p for pattern in config['include'] for p in (root.glob(pattern+'/*') if pattern.endswith('/**') else root.glob(pattern)) if p.is_file()}
    return {p for p in files if not (set(p.relative_to(root).parts) & set(config['exclude_components']))
            and p.name not in config['exclude_names'] and p.suffix not in config['exclude_suffixes']
            and not any(p.name.startswith(prefix) for prefix in config['exclude_prefixes'])}


def code_symlinks(root):
    """代码清单范围内出现的符号链接（文件与目录都算，被排除的组件内部不算）。
    链接会让文件按目标位置解析而逃出任务范围，或让整个目录从清单消失后不再被追踪，因此摘要对它不可信（IR4-03）。
    目录不按排除名/后缀/前缀跳过（IR5-03）：code_files 只按文件名套用这些排除，目录名命中排除名（如 notes.md/）时其内部文件仍入清单，故其中的链接同样要报。"""
    config = json.loads((root / 'specs/snapshot-inputs.json').read_text())['implementation']
    components = set(config['exclude_components'])
    def skipped(p):
        return (p.name in config['exclude_names'] or p.suffix in config['exclude_suffixes']
                or any(p.name.startswith(prefix) for prefix in config['exclude_prefixes']))
    found = set()
    for pattern in config['include']:
        top = root if pattern == '*' else root / pattern[:-3]  # 'apps/**' → apps；'*' → 仓库根
        if top.name in components or not top.is_dir() and not top.is_symlink():
            if top.is_symlink() and not skipped(top):
                found.add(top)
            continue
        if pattern.endswith('/**'):
            for folder, dirs, names in os.walk(top, followlinks=False):
                here = Path(folder)
                found.update(here / n for n in dirs if (here / n).is_symlink() and n not in components)
                dirs[:] = [n for n in dirs if n not in components]  # os.walk 不进入链接目录
                found.update(here / n for n in names if (here / n).is_symlink() and not skipped(here / n))
        else:
            found.update(p for p in top.iterdir() if p.is_symlink() and not skipped(p))
    return found


def code_digest(root, scope=None):
    """代码快照摘要。scope=None 取整个代码清单；scope 为某任务的 allowed_paths 时只取其下文件（按仓库内词法路径判定，
    不解析符号链接）：其他范围的改动不作废该任务证据，本任务范围内任何文件变化照样作废。
    范围内没有任何文件、或代码清单含符号链接时返回 None，不能支撑完成。"""
    if code_symlinks(root):
        return None
    files = code_files(root)
    if scope is not None:
        prefixes = [Path(p) for p in scope]
        files = {p for p in files if any(p.relative_to(root).is_relative_to(prefix) for prefix in prefixes)}
    return digest(root, files) if files else None


def validate(root):
    errors = []
    def check(ok, message):
        if not ok:
            errors.append(message)
    def read(name):
        return json.loads((root / name).read_text())
    try:
        reqs = read('specs/requirements.json')
        scenarios = read('specs/acceptance.json')['cases']
        slices = read('specs/slices.json')['slices']
        task_doc = read('specs/tasks.json')
        tasks = task_doc['tasks']
        decisions = read('specs/decisions.json')['decisions']
        api = read('specs/contracts/openapi.json')
    except (OSError, ValueError, KeyError, TypeError) as e:
        return [f'无法读取规约: {e}']
    check(isinstance(task_doc, dict) and set(task_doc) <= {'tasks'}, f'specs/tasks.json 顶层只能含 tasks，发现 {sorted(set(task_doc)) if isinstance(task_doc, dict) else type(task_doc).__name__}')
    def index(rows, prefix):
        result = {}
        if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
            errors.append(f'{prefix} 清单结构非法（必须是对象数组）')
            return result
        for row in rows:
            id = row.get('id', '')
            check(bool(re.fullmatch(prefix + r'-\d{3}', id)), f'非法 ID: {id}')
            check(id not in result, f'重复 ID: {id}')
            result[id] = row
        return result
    rq = index(reqs['requirements'], 'RQ')
    inv = index(reqs['invariants'], 'INV')
    ac = index(scenarios, 'AC')
    sl = index(slices, 'SLC')
    taskmap = index(tasks, 'TASK')
    dec = index(decisions, 'DEC')
    def refs(values, mapping, owner, field):
        check(isinstance(values, list), f'{owner}.{field} 必须为列表')
        if not isinstance(values, list):
            return
        check(len(set(values)) == len(values), f'{owner}.{field} 重复引用')
        for value in values:
            check(value in mapping, f'{owner}.{field} 未知引用 {value}')
    for id, row in rq.items():
        check(row.get('origin') in ('user_confirmed', 'derived'), f'{id} 来源非法')
        expected = 'confirmed' if row.get('origin') == 'user_confirmed' else 'adopted_constraint'
        check(row.get('status') == expected, f'{id} 来源与确认状态不一致')
        check(bool(row.get('source')) and bool(row.get('statement')), f'{id} 缺来源或行为')
        if row.get('origin') == 'derived':
            refs(row.get('derived_from', []), rq, id, 'derived_from')
            check(bool(row.get('derived_from')) and id not in row.get('derived_from', []), f'{id} 缺有效推导依据')
        check(any(id in c.get('requirements', []) for c in scenarios), f'{id} 缺验收映射')
    for id, row in inv.items():
        refs(row.get('requirements', []), rq, id, 'requirements')
        check(any(id in c.get('invariants', []) for c in scenarios), f'{id} 缺验收映射')
    for id, row in dec.items():
        check(row.get('status') in ('open', 'proposed', 'adopted', 'superseded'), f'{id} 决策状态非法')
        check(row.get('authority') in ('user', 'engineering', 'unresolved'), f'{id} 决策依据非法')
    operations = {}
    methods = {'get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'}
    def resolve(ref):
        if not ref.startswith('#/'):
            raise ValueError(f'本基线仅支持本地引用: {ref}')
        obj = api
        for part in ref[2:].split('/'):
            obj = obj[part.replace('~1', '/').replace('~0', '~')]
        return obj
    def deref(obj):
        return resolve(obj['$ref']) if '$ref' in obj else obj
    def walk(node):
        yield node
        if isinstance(node, dict):
            for value in node.values():
                yield from walk(value)
        elif isinstance(node, list):
            for value in node:
                yield from walk(value)
    check(api.get('openapi') == '3.1.0', 'OpenAPI版本不是本基线3.1.0')
    check(bool(api.get('security')), '缺全局认证声明')
    # SLC-007：须改密账号（管理员或运维脚本重置过密码）的会话只放行这三个入口，其余已认证操作都会被 403 PASSWORD_CHANGE_REQUIRED 拦下，
    # 所以除这三个之外的已认证操作必须声明 403；服务端的放行清单与此处一致，改动任一侧都要同步契约与这里。
    password_change_allowed = {'getCurrentAccount', 'changePassword', 'logout'}
    for node in walk(api):
        if isinstance(node, dict) and '$ref' in node:
            try:
                resolve(node['$ref'])
            except (KeyError, ValueError, TypeError) as e:
                errors.append(f'断开的契约引用: {node["$ref"]}: {e}')
    if any('契约引用' in e for e in errors):
        return errors
    # CHG-011：没有已认证账号的入口（登录、注册）可以豁免幂等键；豁免清单的每一项都在下面的循环里逐条核对
    exempt = {}
    for entry in api.get('x-idempotency', {}).get('exempt', []):
        exempt[entry.get('operationId') if isinstance(entry, dict) else None] = entry
    for path, item in api.get('paths', {}).items():
        for method, op in item.items():
            if method not in methods:
                continue
            id = op.get('operationId', '')
            check(bool(id) and id not in operations, f'非法或重复operationId: {id}')
            operations[id] = op
            refs(op.get('x-requirements', []), rq, id, 'x-requirements')
            refs(op.get('x-invariants', []), inv, id, 'x-invariants')
            check(bool(op.get('x-requirements')), f'{id} 无需求映射')
            # security 只接受两种形状：恰为全局认证要求（已认证入口），或恰为 [{}]（空的安全要求 = 显式匿名入口，只允许出现在没有已认证账号的 POST 上）。
            # OR 写法 [{bearerAuth}, {}]、空数组（继承全局声明）、重复项等都拒绝：它们既不是显式匿名也不是纯认证要求，
            # 匿名判定会与豁免登记脱节（服务端只把恰为 [{}] 的入口当匿名）。
            security = op.get('security', api.get('security'))
            check(security in ([{}], api.get('security')), f'{id} security 只能是全局认证要求或 [{{}}]')
            check(bool(security), f'{id} 意外允许匿名访问')
            anonymous = security == [{}]
            check(not anonymous or method == 'post', f'{id} 匿名入口只能是 POST')
            params = [deref(p) for p in item.get('parameters', []) + op.get('parameters', [])]
            for name in re.findall(r'\{([^}]+)\}', path):
                check(any(p.get('name') == name and p.get('in') == 'path' and p.get('required') for p in params), f'{id} 缺路径参数 {name}')
            # POST 至少声明 200/201/202 之一（创建类为 201；恢复/确认等不建新资源的为 200；异步受理可为 202），且必须有 409 与幂等键。
            # 豁免的匿名入口没有已认证账号，幂等作用域无从建立：不要求幂等键与 409，改为必须声明凭证或资格被拒（401 或 403）与限流 429。
            # 重复提交不产生第二个资源靠天然唯一键（如手机号），由就绪审查核对，检查器不声称验证。未登记的匿名 POST 仍按普通 POST 检查。
            if method == 'post':
                check(any(c in op.get('responses', {}) for c in ('200', '201', '202')), f'{id} 缺 2xx 成功响应')
                if id in exempt:
                    check(anonymous, f'{id} 幂等豁免只允许显式匿名入口')
                    check(bool(str(exempt[id].get('reason', '')).strip()), f'{id} 幂等豁免缺理由')
                    responses = set(op.get('responses', {}))
                    check({'422', '429', '503'}.issubset(responses) and bool({'401', '403'} & responses), f'{id} 缺必要响应')
                    required_codes = set()
                else:
                    check(not anonymous, f'{id} 匿名入口必须登记幂等豁免')
                    check(any(p.get('name') == 'Idempotency-Key' and p.get('required') for p in params), f'{id} 缺幂等键')
                    required_codes = {'401', '404', '422', '503', '409'}
            else:
                required_codes = {'401', '404', '422', '503', '200'}
            if not anonymous and id not in password_change_allowed:
                required_codes.add('403')
            check(required_codes.issubset(op.get('responses', {})), f'{id} 缺必要响应')
            check(any(id in c.get('operations', []) for c in scenarios), f'{id} 无验收场景')
    for exempt_id in sorted(set(exempt) - set(operations)):
        errors.append(f'幂等豁免清单引用了不存在的操作: {exempt_id}')
    for allowed_id in sorted(password_change_allowed - set(operations)):
        errors.append(f'须改密放行清单引用了不存在的操作: {allowed_id}')
    # Validate only the schema vocabulary used in this baseline. No claim of full OAS validation.
    def sample(schema, value, where):
        schema = deref(schema)
        # oneOf：至少一个分支完整通过才算通过（否则示例落在两个形状之间也不会被发现）；各分支的错误先暂存、不外露，
        # 全部失败时合并成一条。分支之外若还有别的关键字，继续按原有逻辑校验。
        if 'oneOf' in schema:
            branches = []
            for branch in schema['oneOf']:
                before = len(errors)
                sample(branch, value, where)
                branches.append(errors[before:])
                del errors[before:]
            if all(branches):
                errors.append(f'{where} 示例不符合 oneOf 的任何分支：' + '；'.join(
                    f'分支{i + 1} {msgs[0]}' for i, msgs in enumerate(branches)))
            if set(schema) <= {'oneOf', 'description'}:
                return
        types = schema.get('type', [])
        types = [types] if isinstance(types, str) else types
        matches = {'object': isinstance(value, dict), 'array': isinstance(value, list), 'string': isinstance(value, str),
                   'integer': isinstance(value, int) and not isinstance(value, bool), 'number': isinstance(value, (int, float)) and not isinstance(value, bool),
                   'null': value is None, 'boolean': isinstance(value, bool)}
        if types and not any(matches.get(t, False) for t in types):
            errors.append(f'{where} 示例类型不符'); return
        if 'enum' in schema:
            check(value in schema['enum'], f'{where} 示例枚举不符')
        if isinstance(value, dict):
            props = schema.get('properties', {})
            check(set(schema.get('required', [])).issubset(value), f'{where} 示例缺必需字段')
            if schema.get('additionalProperties') is False:
                check(set(value).issubset(props), f'{where} 示例有未知字段')
            for k, v in value.items():
                if k in props: sample(props[k], v, where + '.' + k)
        if isinstance(value, list):
            check(len(value) <= schema.get('maxItems', sys.maxsize), f'{where} 示例数组过长')
            for v in value: sample(schema.get('items', {}), v, where + '[]')
        if isinstance(value, str):
            check(schema.get('minLength', 0) <= len(value) <= schema.get('maxLength', sys.maxsize), f'{where} 示例长度不符')
            if 'pattern' in schema: check(bool(re.search(schema['pattern'], value)), f'{where} 示例pattern不符')
            try:
                if schema.get('format') == 'date':
                    assert re.fullmatch(r'\d{4}-\d{2}-\d{2}', value); datetime.date.fromisoformat(value)
                if schema.get('format') == 'uuid': uuid.UUID(value)
                if schema.get('format') == 'date-time':
                    assert datetime.datetime.fromisoformat(value.replace('Z', '+00:00')).tzinfo
            except (ValueError, AssertionError):
                errors.append(f'{where} 示例format不符')
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            check(schema.get('minimum', -float('inf')) <= value <= schema.get('maximum', float('inf')), f'{where} 示例数值范围不符')
    for name, schema in api['components']['schemas'].items():
        check(set(schema.get('required', [])).issubset(schema.get('properties', {})), f'{name} required字段未定义')
        for value in schema.get('examples', []): sample(schema, value, name)
    for node in walk(api):
        if isinstance(node, dict) and 'schema' in node:
            if 'example' in node: sample(node['schema'], node['example'], 'media')
            if isinstance(node.get('examples'), dict):
                for name, entry in node['examples'].items():
                    entry = deref(entry)
                    if 'value' in entry: sample(node['schema'], entry['value'], name)
    manifest = read('specs/snapshot-inputs.json')
    check({'AGENTS.md','specs/**','tools/**/*.py'}.issubset(manifest.get('specification', [])), '快照遗漏规约或检查工具')
    code_manifest = manifest.get('implementation', {})
    check({'apps/**','services/**','tests/**','scripts/**','ci/**','.github/**','*'}.issubset(code_manifest.get('include', [])), '快照遗漏构建或执行依赖')
    check(not (set(code_manifest.get('exclude_components', [])) & {'apps','services','tests','scripts','ci','.github'}), '快照错误排除源码目录')
    check(manifest.get('operational_state') == OPERATIONAL_STATE, '快照运行态清单只能且必须是 specs/tasks.json')
    current_spec = spec_digest(root)
    def evidence(paths, owner):
        valid = []
        for name in paths:
            try:
                p = (root / name).resolve()
                if not p.is_relative_to(root.resolve()): raise ValueError('路径逃逸')
                e = json.loads(p.read_text())
                required = {'id','layer','task','spec_digest','code_digest','cases','command','exit_code','output_path','timestamp','environment'}
                check(required.issubset(e), f'{owner} 证据缺字段 {name}')
                check(e.get('layer') in LAYERS, f'{owner} 证据层非法')
                check(bool(e.get('command')) and bool(e.get('environment')), f'{owner} 缺执行环境或命令')
                try:
                    parsed = datetime.datetime.fromisoformat(e.get('timestamp', '').replace('Z', '+00:00'))
                    check(parsed.tzinfo is not None, f'{owner} 时间缺时区')
                except ValueError:
                    errors.append(f'{owner} 证据时间非法')
                check(e.get('exit_code') == 0, f'{owner} 证据命令失败')
                check(e.get('spec_digest') == current_spec, f'{owner} 证据规约快照过期')
                if e.get('layer') != 'spec_check':
                    # 证据绑定其所属任务 allowed_paths 范围内的代码快照：别的任务开工不作废本任务证据，本任务范围内任何改动照样作废
                    owner_task = taskmap.get(e.get('task'))
                    check(owner_task is not None, f'{owner} 证据未归属已知任务 {name}')
                    scoped = code_digest(root, owner_task.get('allowed_paths')) if owner_task else None
                    check(scoped is not None and e.get('code_digest') == scoped, f'{owner} 缺当前代码证据')
                refs(e.get('cases', []), ac, owner, 'evidence.cases')
                output = (root / e.get('output_path', '')).resolve()
                check(output.is_relative_to(root.resolve()) and output.is_file() and bool(output.read_text().strip()), f'{owner} 缺实际输出文件')
                if e.get('layer') == 'independent_review':
                    check(bool(e.get('reviewer')) and isinstance(e.get('findings'), list), f'{owner} 缺独立审查详情')
                    check(not any(f.get('status') == 'open' and f.get('blocking') for f in e.get('findings', [])), f'{owner} 存在阻断审查项')
                valid.append(e)
            except (OSError, ValueError, TypeError, KeyError) as ex:
                errors.append(f'{owner} 证据不可读 {name}: {ex}')
        return valid
    for id, row in ac.items():
        refs(row.get('requirements', []), rq, id, 'requirements')
        refs(row.get('invariants', []), inv, id, 'invariants')
        refs(row.get('operations', []), operations, id, 'operations')
        check(row.get('slice') in sl, f'{id} 切片不存在')
        check(all(isinstance(row.get(k), str) and row[k].strip() for k in ('given','when','then')), f'{id} 缺可观察场景')
        check(row.get('status') in ('specified','verified'), f'{id} 验收状态非法')
        if row.get('status') == 'verified':
            proof = evidence(row.get('evidence', []), id)
            check(any(id in e.get('cases', []) and e.get('layer') in ('integration','device') for e in proof), f'{id} 无真实验证证据')
    for id, row in sl.items():
        refs(row.get('requirements', []), rq, id, 'requirements'); refs(row.get('invariants', []), inv, id, 'invariants')
        refs(row.get('operations', []), operations, id, 'operations'); refs(row.get('cases', []), ac, id, 'cases')
        check(row.get('status') in ('outline','specified','ready'), f'{id} 切片状态非法')
        for cid in row.get('cases', []):
            check(ac.get(cid, {}).get('slice') == id, f'{id} 场景归属不一致 {cid}')
        if row.get('status') != 'outline':
            check((root / row.get('path', '')).is_file(), f'{id} 缺详细切片文件')
            for oid in row.get('operations', []):
                check(any(oid in ac.get(cid, {}).get('operations', []) for cid in row.get('cases', [])), f'{id} 操作无本切片验收 {oid}')
            check(any(ac.get(cid, {}).get('kind') == 'negative' for cid in row.get('cases', [])), f'{id} 缺反例')
        refs(row.get('blocking_decisions', []), dec, id, 'blocking_decisions')
        if row.get('status') == 'ready':
            check(all(dec.get(d, {}).get('status') == 'adopted' for d in row.get('blocking_decisions', [])), f'{id} ready依赖未决决策')
            for iid in row.get('invariants', []):
                kinds = {ac.get(cid, {}).get('kind') for cid in row.get('cases', []) if iid in ac.get(cid, {}).get('invariants', [])}
                check({'positive','negative'}.issubset(kinds), f'{id} ready不变量缺成功或反例 {iid}')
            # Semantic readiness is deliberately not inferred from a clean linter.
            review = row.get('review')
            check(bool(review), f'{id} ready缺独立语义审查')
            if review:
                try:
                    review_path = (root / review).resolve()
                    if not review_path.is_relative_to(root.resolve()): raise ValueError('审查路径逃逸')
                    r = json.loads(review_path.read_text())
                    check(r.get('spec_digest') == current_spec and r.get('verdict') == 'ready' and bool(r.get('reviewer')), f'{id} ready审查缺失或过期')
                    check(r.get('task_definitions_digest') == task_definitions_digest(root), f'{id} 任务定义已变化，就绪审查过期')
                    check(r.get('slice') == id, f'{id} 借用其他切片审查')
                    check(isinstance(r.get('findings'), list), f'{id} 审查缺发现清单')
                    check(not any(f.get('blocking') and f.get('status') not in ('resolved','closed') for f in r.get('findings', [])), f'{id} 仍有未解决的阻断审查项')
                    scope = r.get('scope', {})
                    check(set(row.get('operations', [])).issubset(scope.get('operations', [])) and set(row.get('invariants', [])).issubset(scope.get('invariants', [])), f'{id} 审查范围不足')
                except (ValueError, OSError, TypeError): errors.append(f'{id} ready审查不可读')
    links = sorted(p.relative_to(root).as_posix() for p in code_symlinks(root))
    if links:
        errors.append('代码清单含符号链接，代码摘要不可信: ' + ', '.join(links))
    for id, row in taskmap.items():
        refs(row.get('requirements', []), rq, id, 'requirements'); refs(row.get('cases', []), ac, id, 'cases')
        refs(row.get('blocking_decisions', []), dec, id, 'blocking_decisions')
        refs(row.get('depends_on', []), taskmap, id, 'depends_on')
        check(set(row) <= TASK_KEYS, f'{id} 任务对象含未知键 {sorted(set(row) - TASK_KEYS)}')
        check({'id', *TASK_DEFINITION_FIELDS, 'status'} <= set(row), f'{id} 缺任务定义字段 {sorted({"id", *TASK_DEFINITION_FIELDS, "status"} - set(row))}')
        check(row.get('slice') in sl, f'{id} 任务切片不存在')
        check(row.get('status') in ('blocked','planned','in_progress','done'), f'{id} 任务状态非法')
        check(bool(row.get('allowed_paths')), f'{id} 缺变更范围')
        check(bool(row.get('cases')), f'{id} 缺任务验收')
        required = set(row.get('required_evidence', []))
        check(required.issubset(LAYERS) and 'independent_review' in required and bool(required & {'integration','device'}), f'{id} 缺运行及独立审查门槛')
        if row.get('status') in ('in_progress','done'):
            check(all(taskmap.get(d, {}).get('status') == 'done' for d in row.get('depends_on', [])), f'{id} 前置任务未完成')
            check(sl.get(row.get('slice'), {}).get('status') == 'ready', f'{id} 切片尚未ready')
            check(all(dec.get(d, {}).get('status') == 'adopted' for d in row.get('blocking_decisions', [])), f'{id} 依赖未决决策')
        if row.get('status') in ('in_progress', 'done'):
            # in_progress 期间已挂上的证据同样必须对应当前规约与代码（可以缺层，但不能过期或借用）
            proof = evidence(row.get('evidence', []), id)
            check(all(e.get('task') == id for e in proof), f'{id} 借用其他任务证据')
        if row.get('status') == 'done':
            proof = [e for e in evidence(row.get('evidence', []), id)]
            layers = {e.get('layer') for e in proof}
            check(set(row.get('required_evidence', [])).issubset(layers), f'{id} 缺必要证据层')
            covered = {c for e in proof if e.get('layer') in ('integration','device') for c in e.get('cases', [])}
            check(set(row.get('cases', [])).issubset(covered), f'{id} 验收未全部有运行证据')
    visiting, visited = set(), set()
    def visit(id):
        if id in visiting:
            errors.append(f'任务依赖成环: {id}'); return
        if id in visited or id not in taskmap: return
        visiting.add(id)
        for dep in taskmap[id].get('depends_on', []): visit(dep)
        visiting.remove(id); visited.add(id)
    for id in taskmap: visit(id)
    return errors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--digest', action='store_true')
    parser.add_argument('--task-digest', action='store_true', help='任务定义摘要（由就绪审查记录绑定）')
    parser.add_argument('--code-digest', nargs='?', const='*', help='代码快照摘要；给定任务ID时只取其 allowed_paths 范围（证据 JSON 的 code_digest）')
    args = parser.parse_args()
    root = args.root.resolve()

    def fail(errors):
        print('\n'.join('FAIL: ' + e for e in errors)); return 1

    try:
        if args.digest:
            print(spec_digest(root)); return 0
        if args.code_digest is not None:
            if args.code_digest == '*':
                print(code_digest(root) or ''); return 0
            shape = tasks_shape_errors(root)
            if shape:
                return fail(shape)  # IR5-02：结构非法时不给摘要，门禁语义与 validate 一致
            tasks = {t['id']: t for t in json.loads((root / 'specs/tasks.json').read_text())['tasks']}
            if args.code_digest not in tasks:
                print('未知任务: ' + args.code_digest, file=sys.stderr); return 2
            links = code_symlinks(root)
            if links:
                print('代码清单含符号链接，代码摘要不可信: ' + ', '.join(sorted(p.relative_to(root).as_posix() for p in links)), file=sys.stderr); return 2
            print(code_digest(root, tasks[args.code_digest].get('allowed_paths')) or ''); return 0
        if args.task_digest:
            shape = tasks_shape_errors(root)
            if shape:
                return fail(shape)
            print(task_definitions_digest(root)); return 0
        errors = validate(root)
    except Exception as e:  # 任何未预料的情况都输出 FAIL，不以堆栈代替结论（IR5-01：摘要路径同样守卫）
        errors = [f'检查器异常（响亮失败）: {type(e).__name__}: {e}']
    if errors:
        print('\n'.join('FAIL: ' + e for e in errors)); return 1
    print('PASS: 规约结构、ID映射、本地契约引用、示例及完成证据规则一致。')
    print('SPEC_SHA256=' + spec_digest(root))
    print('TASK_DEFINITIONS_SHA256=' + task_definitions_digest(root))
    print('产品实现/集成/真机：未验证。本检查不能替代独立语义审查。')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
