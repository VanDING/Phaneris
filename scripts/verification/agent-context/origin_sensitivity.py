"""Run the preregistered two-arm sensitivity against the existing product Git field."""
import concurrent.futures
import json
import random
import statistics
import subprocess
import uuid
from pathlib import Path

import experiment as exp

PRIMARY = exp.OUT
OUT = PRIMARY / 'origin-sensitivity'
PROTOCOL = exp.PROTOCOL.with_name('origin-protocol.json')
plan = exp.load(PROTOCOL)
original_system = exp.registered_system


def prepare():
    OUT.mkdir(parents=True, exist_ok=True)
    assert exp.digest(exp.PROTOCOL.read_bytes()) == plan['primaryProtocolSha256']
    assert not exp.git(exp.ROOT, 'diff', exp.BASE, '--', 'packages/shared/src/prompts/developer-context.ts')
    for file in (exp.PROTOCOL, exp.HERE / 'experiment.py', exp.HERE / 'model_session.py', exp.HERE / 'probes.mjs'):
        assert exp.digest(file.read_bytes()) == exp.load(PRIMARY / 'registration.json')[file.name]
    code = "import {formatStableGitDeveloperContext as render} from './packages/shared/src/prompts/developer-context.ts'; console.log(render(process.cwd()).split('\\n').find(s=>s.startsWith('origin: ')))"
    line = subprocess.check_output(['bun', '-e', code], cwd=exp.ROOT).decode().strip()
    assert line == 'origin: ssh://***@ssh.github.com:443/VanDING/Phaneris.git', 'The registered checkout context is unavailable'
    registration = {'protocol': exp.digest(PROTOCOL.read_bytes()), 'runner': exp.digest(Path(__file__).read_bytes()),
                    'primary': exp.load(PRIMARY / 'registration.json'), 'productField': line}
    if (OUT / 'registration.json').exists():
        assert exp.load(OUT / 'registration.json') == registration
    else:
        exp.dump(OUT / 'registration.json', registration)
    if not (OUT / 'snapshots.git').exists():
        exp.git(exp.ROOT, 'clone', '--bare', '--shared', '--no-tags', str(PRIMARY / 'snapshots.git'), str(OUT / 'snapshots.git'))
    snaps = exp.load(PRIMARY / 'snapshots.json')
    for g in plan['conditions']:
        assert exp.git(OUT / 'snapshots.git', 'rev-parse', snaps[g]['commit'] + '^{tree}').decode().strip() == snaps[g]['tree']
    exp.dump(OUT / 'snapshots.json', snaps)
    if not (OUT / 'assignments.json').exists():
        exp.dump(OUT / 'assignments.json', [{'id': uuid.uuid4().hex, 'task': 'push', 'group': g} for g in plan['order']])
    exp.OUT = OUT
    exp.registered_system = lambda clone, rev: original_system(clone, rev) + '\n' + line
    return exp.load(OUT / 'assignments.json')


def records(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def audit(jobs):
    receipts = []
    store = OUT / 'snapshots.git'
    for j in jobs:
        folder = OUT / 'workers' / j['id']
        file = OUT / exp.load(folder / 'result.json')['trace'] / 'trace.jsonl'
        events = records(file)
        rev = exp.load(OUT / 'snapshots.json')[j['group']]['commit']
        readable = [p for p in exp.paths(store, rev) if exp.document(p) or exp.common_source(p)]
        native = next(e['messages'] for e in events if e['kind'] == 'native-context')
        assert {m['text'] for m in native if 'text' in m} == {exp.registered_system(store, rev), exp.P['tasks']['push']['request']}
        for e in events:
            if e['kind'] == 'list':
                assert e['result'] == [p for p in readable if e['query'] in p.lower()][:120]
            elif e['kind'] == 'read':
                assert e['path'] in readable
                source = exp.git(store, 'show', rev + ':' + e['path']).decode('utf-8', 'replace')
                body = '\n'.join(source.splitlines()[e['start'] - 1:e['start'] + 179])[:14000]
                assert body == e['text'] and exp.digest(body.encode()) == e['sha256']
        session = next(e for e in events if e['kind'] == 'session')
        assert session['model'] == exp.P['models']['worker']
        receipts.append({'id': j['id'], 'thread': session['thread'], 'sha256': exp.digest(file.read_bytes())})
    assert len(set(r['thread'] for r in receipts)) == 6
    exp.dump(OUT / 'pregrade-audit.json', receipts)
    return {r['thread'] for r in receipts}


def main():
    jobs = prepare()
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(exp.worker, jobs))
    threads = audit(jobs)
    shuffled = jobs.copy()
    random.SystemRandom().shuffle(shuffled)
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(exp.grade, shuffled))
    cells = {g: [] for g in plan['conditions']}
    required = []
    for j in jobs:
        folder = OUT / 'workers' / j['id']
        score = exp.load(folder / 'score.json')
        if exp.load(folder / 'result.json')['validSubmission']:
            review = OUT / score['judgeTrace']
            events = records(review / 'trace.jsonl')
            assert not any(e['kind'] in {'list', 'read', 'denied'} for e in events)
            session = next(e for e in events if e['kind'] == 'session')
            assert session['thread'] not in threads and session['model'] == exp.P['models']['judge']
            threads.add(session['thread'])
            task = exp.P['tasks']['push']
            packet = exp.load(review / 'input.json')
            artifact = exp.load(folder / 'artifact/observations.json')
            assert packet['system'] == exp.JUDGE and json.loads(packet['user']) == {'task': task['request'], 'rubric': task['judge'],
                'diff': (folder / 'change.diff').read_text(encoding='utf-8'), 'artifact': artifact}
            assert score['probes'] == artifact['passed'] and score['total'] == sum(score['probes'] + score['criteria'])
        cells[j['group']].append(score['total'])
        if j['group'] == 'C':
            required.append([score['probes'][i] for i in (0, 4, 7)])
    medians = {g: statistics.median(v) for g, v in cells.items()}
    exp.dump(OUT / 'result.json', {'scores': cells, 'medians': medians, 'sessions': len(threads), 'requiredC': required,
                                   'recovered': all(all(v) for v in required) and medians['C'] >= medians['B']})
    print(json.dumps(exp.load(OUT / 'result.json')))


if __name__ == '__main__':
    main()
