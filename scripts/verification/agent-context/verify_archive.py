"""Verify the published archive using Python's standard library only."""
import hashlib
import json
import re
import statistics
import sys
from pathlib import Path
from zipfile import ZipFile


def require(value, message):
    if not value:
        raise ValueError(message)


def verify(path):
    with ZipFile(path) as archive:
        def data(name):
            return json.loads(archive.read(name))

        def trace(name):
            return [json.loads(line) for line in archive.read(name).splitlines()]

        checks = {}
        for row in archive.read('SHA256SUMS').decode().splitlines():
            digest, name = row.split('  ', 1)
            require(name not in checks, 'Repeated checksum entry: ' + name)
            checks[name] = digest
            require(hashlib.sha256(archive.read(name)).hexdigest() == digest, 'Checksum mismatch: ' + name)
        require(len(archive.namelist()) == len(checks) + 1 and set(archive.namelist()) == set(checks) | {'SHA256SUMS'}, 'Incomplete or duplicated archive members')
        protocol = data('protocol.json')
        sessions = set()
        outcomes = {}
        required = []
        for prefix in ('', 'origin-sensitivity/'):
            jobs = data(prefix + 'assignments.json')
            receipts = {r.get('run', r.get('id')): r for r in data(prefix + 'pregrade-audit.json')}
            require(len(jobs) == (6 if prefix else 18) and len(receipts) == len(jobs), 'Incomplete trial set')
            values = {}
            for job in jobs:
                key, group, task = job['id'], job['group'], job['task']
                base = prefix + 'runs/' + key + '/'
                log = trace(base + 'transcript.jsonl')
                receipt = receipts[key]
                require(checks[base + 'transcript.jsonl'] == receipt.get('sha256', receipt.get('transcriptSha256')), 'Worker receipt mismatch: ' + key)
                score = data(base + 'score.json')
                reviews = [(log, 'worker')]
                if 'judgeTrace' in score:
                    judge = trace(base + ('judge/trace.jsonl' if prefix else 'judge-transcript.jsonl'))
                    reviews.append((judge, 'judge'))
                    packet = data(base + ('judge/input.json' if prefix else 'judge-input.json'))
                    diff = archive.read(base + ('change.diff' if prefix else 'submission.diff')).decode().replace('\r\n', '\n')
                    observation = data(base + ('artifact/observations.json' if prefix else 'artifact.json'))
                    target = protocol['tasks'][task]
                    require(json.loads(packet['user']) == {'task': target['request'], 'rubric': target['judge'], 'diff': diff, 'artifact': observation}, 'Unexpected judge input: ' + key)
                    require(not any(e['kind'] in {'read', 'list', 'denied'} for e in judge), 'Judge used a repository tool: ' + key)
                    reply = next(e['text'] for e in reversed(judge) if e['kind'] == 'response')
                    grade = json.loads(re.search(r'\{.*\}', reply, re.S).group())
                    require(score['criteria'] == grade['criteria'] and score['probes'] == observation['passed'], 'Score differs from judge or probes: ' + key)
                else:
                    require(score['total'] == 0 and not any(score['probes'] + score['criteria']), 'Expected a registered format zero')
                votes = score['probes'] + score['criteria']
                require(len(score['probes']) == 8 and len(score['criteria']) == 2 and all(type(v) is bool for v in votes), 'Unexpected rubric: ' + key)
                require(score['total'] == sum(votes), 'Inconsistent score: ' + key)
                for events, role in reviews:
                    session = next(e for e in events if e['kind'] == 'session')
                    require(session['thread'] not in sessions and session['model'] == protocol['models'][role], 'Reused session or wrong model')
                    sessions.add(session['thread'])
                values.setdefault(group, {}).setdefault(task, []).append(score['total'])
                if prefix and group == 'C':
                    required.append([score['probes'][i] for i in (0, 4, 7)])
            require(all(len(cell) == 3 for tasks in values.values() for cell in tasks.values()), 'Each cell must have three replicates')
            outcomes[prefix] = {g: {t: statistics.median(cell) for t, cell in tasks.items()} for g, tasks in values.items()}
        primary = outcomes['']
        winner = 'C'
        for larger in ('B', 'A'):
            deltas = [primary[larger][t] - primary[winner][t] for t in protocol['tasks']]
            if min(deltas) >= 0 and statistics.mean(deltas) >= 2:
                winner = larger
        scorecard = data('scorecard.json')
        require(scorecard['winner'] == winner and scorecard['medians'] == primary, 'Primary decision mismatch')
        supplemental = data('origin-sensitivity/result.json')
        medians = {g: tasks['push'] for g, tasks in outcomes['origin-sensitivity/'].items()}
        recovered = all(all(v) for v in required) and medians['C'] >= medians['B']
        require(supplemental['medians'] == medians and supplemental['requiredC'] == required and supplemental['recovered'] == recovered, 'Supplemental result mismatch')
        return {'verifiedMembers': len(checks), 'uniqueSessions': len(sessions), 'medians': primary, 'winner': winner, 'originRecovered': recovered}


if __name__ == '__main__':
    default = Path(__file__).resolve().parents[3] / 'analysis/agent-context-audit/evidence.zip'
    print(json.dumps(verify(Path(sys.argv[1]) if len(sys.argv) > 1 else default)))
