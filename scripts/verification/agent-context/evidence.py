"""Independently verify the scored artifacts and pack only experiment-owned evidence."""
import collections
import csv
import json
import statistics
from zipfile import ZIP_DEFLATED, ZipFile

from experiment import BASE, HERE, OUT, P, PROTOCOL, ROOT, WORK, JUDGE, digest, document, dump, git, load, paths


def records(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def main():
    registration = load(OUT / "registration.json")
    for f in [PROTOCOL, HERE / "probes.mjs", HERE / "model_session.py", HERE / "experiment.py"]:
        assert digest(f.read_bytes()) == registration[f.name]
    snapshots = load(OUT / "snapshots.json")
    store = OUT / "snapshots.git"
    original = paths(store, BASE)
    docs = {p for p in original if document(p)}
    available = {k: set(paths(store, snap["commit"])) & docs for k, snap in snapshots.items()}
    assert available["A"] == docs and available["C"] == {"AGENTS.md"}
    scorecard = load(OUT / "scorecard.json")
    opened = collections.Counter()
    listed = collections.Counter()
    all_sessions = set()
    counts = collections.Counter()
    runs = []
    members = {}
    interrupted = []
    pregrade = {r['run']: r for r in load(OUT / 'pregrade-audit.json')}
    for job in load(OUT / "assignments.json"):
        key, g, task = job["id"], job["group"], job["task"]
        folder = OUT / "workers" / key
        result = load(folder / "result.json")
        trace_file = OUT / result["trace"] / "trace.jsonl"
        events = records(trace_file)
        assert pregrade[key]['passed'] and pregrade[key]['transcriptSha256'] == digest(trace_file.read_bytes())
        for path in folder.glob('session-*/trace.jsonl'):
            if path == trace_file:
                continue
            discarded = records(path)
            assert not any(v['kind'] == 'response' for v in discarded)
            interrupted.append({'run': key, 'model': P['models']['worker'], 'finalResponse': False, 'sha256': digest(path.read_bytes())})
            members['interrupted/' + key + '/' + path.parent.name + '.jsonl'] = path
        primary = load(folder / "score.json")
        score = primary
        reviews = [(events, 'worker')]
        if result["validSubmission"]:
            jfolder = OUT / score["judgeTrace"]
            judge = records(jfolder / "trace.jsonl")
            reviews.append((judge, 'judge'))
        else:
            assert primary['total'] == 0 and not any(primary['probes'] + primary['criteria'])
        for logs, role in reviews:
            sessions = [v for v in logs if v["kind"] == "session"]
            assert len(sessions) == 1 and sessions[0]["thread"] not in all_sessions
            assert sessions[0]["model"] == P["models"][role]
            all_sessions.add(sessions[0]["thread"])
            assert sum(e["kind"] == "native-context" for e in logs) == 1
        rev = snapshots[g]["commit"]
        root = git(store, "show", rev + ":AGENTS.md").decode()
        system = WORK + "\nRepository instructions from AGENTS.md\n" + root
        if g == "A":
            skill = ".agents/skills/coss/SKILL.md"
            header = git(store, "show", rev + ":" + skill).decode().split("---")[1].splitlines()
            system += "\nAvailable repository skill at " + skill + "\n" + "\n".join(
                next(l for l in header if l.startswith(field + ": ")) for field in ("name", "description"))
        native = next(e["messages"] for e in events if e["kind"] == "native-context")
        assert {c["text"] for c in native if "text" in c} == {system, P["tasks"][task]["request"]}
        assert OUT.joinpath("registration.json").stat().st_mtime_ns <= trace_file.stat().st_mtime_ns
        read = set()
        seen = set()
        read_bytes = 0
        for e in events:
            if e["kind"] == "list":
                seen.update(e["result"])
            if e["kind"] != "read":
                continue
            path = e["path"]
            source = git(store, "show", rev + ":" + path).decode("utf-8", "replace")
            body = "\n".join(source.splitlines()[e["start"] - 1:e["start"] + 179])[:14000]
            assert e["text"] == body and digest(body.encode()) == e["sha256"]
            if body:
                read.add(path)
                if path in docs:
                    read_bytes += len(body.encode())
        assert not ((read | seen) & (docs - available[g]))
        assert not any(k.startswith(("analysis/agent-context-audit/", "scripts/verification/agent-context/")) for k in read | seen)
        opened.update((g, p) for p in read)
        listed.update((g, p) for p in seen - read)
        if result['validSubmission']:
            packet = load(jfolder / "input.json")
            assert packet["system"] == JUDGE
            blind = json.loads(packet["user"])
            assert set(blind) == {"task", "rubric", "diff", "artifact"}
            patch = (folder / "change.diff").read_text(encoding="utf-8")
            artifact = load(folder / "artifact/observations.json")
            assert blind == {"task": P["tasks"][task]["request"], "rubric": P["tasks"][task]["judge"], "diff": patch, "artifact": artifact}
            assert all(e["kind"] not in {"read", "list", "denied"} for e in judge)
            assert len(artifact["passed"]) == 8 and all(type(v) is bool for v in artifact["passed"])
            assert score["total"] == sum(score["criteria"]) + sum(artifact["passed"])
        assert primary["total"] == scorecard["runs"][key]["total"]
        tokens = [e["tokens"]["total"] for e in events if e["kind"] == "usage"][-1]
        runs.append({"id": key, "condition": g, "task": task, "points": primary["total"], "automatic": sum(primary["probes"]),
            "judge": sum(primary["criteria"]), "grade_mode": "primary" if result["validSubmission"] else "format-zero",
            "injected_repository_bytes": len(system.removeprefix(WORK + "\nRepository instructions from AGENTS.md\n").encode()),
            "explicit_doc_payload_bytes": read_bytes, "input_tokens_including_cache": tokens["inputTokens"],
            "cached_input_tokens": tokens["cachedInputTokens"], "output_tokens": tokens["outputTokens"]})
        counts[g, task] += 1
        members["runs/" + key + "/transcript.jsonl"] = trace_file
        members["runs/" + key + "/submission.txt"] = folder / "answer.txt"
        members["runs/" + key + "/score.json"] = folder / "score.json"
        if not result['validSubmission']:
            continue
        prefix = "runs/" + key + "/"
        for name, f in {
            "submission.diff": folder / "change.diff", "artifact.json": folder / "artifact/observations.json",
            "build.js" if task == "button" else "pre-push": folder / "artifact" / ("component.js" if task == "button" else "pre-push"),
            "judge-input.json": jfolder / "input.json", "judge-transcript.jsonl": jfolder / "trace.jsonl",
            "score.json": folder / "score.json",
        }.items():
            if name == 'build.js' and artifact.get('build') == 'failed':
                continue
            members[prefix + name] = f
    assert len(all_sessions) == 18 + sum(r['grade_mode'] == 'primary' for r in runs) and list(sorted(counts.values())) == [3] * 6
    for g in "ABC":
        for task in P["tasks"]:
            assert scorecard["medians"][g][task] == statistics.median(r["points"] for r in runs if r["condition"] == g and r["task"] == task)
    with (OUT / "runs.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(runs[0]))
        writer.writeheader()
        writer.writerows(runs)
    with (OUT / "document-exposure.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["path", *[g + "_" + field for g in "ABC" for field in ("available", "injected_sessions", "opened_sessions", "listed_only_sessions")]])
        for p in sorted(docs):
            row = [p]
            for g in "ABC":
                injected = p == "AGENTS.md" or (p == ".agents/skills/coss/SKILL.md" and g == "A")
                row.extend([int(p in available[g]), 6 if injected else 0, opened[g,p], listed[g,p]])
            writer.writerow(row)
    with (OUT / 'file-disposition.csv').open('w', encoding='utf-8-sig', newline='') as f:
        winner = scorecard['winner']
        writer = csv.writer(f)
        writer.writerow(['path', 'baseline_bytes', 'audience', 'available_in_winner', 'disposition', 'basis'])
        with (OUT / 'inventory/files.csv').open(encoding='utf-8-sig') as source:
            for row in csv.DictReader(source):
                path = row['path']
                if path not in docs:
                    continue
                member = path in available[winner]
                if path == 'AGENTS.md':
                    action, basis = 'use winning root', f'Condition {winner} selected by the registered rule on the two tasks'
                elif path in P['domainSections'] and winner == 'B':
                    action, basis = 'use selected domain sections', 'available in B; independent value was not measured'
                elif path.startswith('.agents/skills/') and winner != 'A':
                    action, basis = 'retire repository coding skill', 'A missed the registered adoption threshold; local import evidence is in inventory/skill-imports.jsonl'
                elif path in {'docs/architecture/session-snapshot-reads.md','docs/architecture/rpc-workspace-scope.md'}:
                    action, basis = 'condense after contract checks', 'operator decisions remain; linked transport, storage and workspace workflows exercise implementation'
                elif member:
                    action, basis = 'available on demand', 'also serves maintainers or product design; no individual causal finding'
                else:
                    action, basis = 'outside winning coding context', 'shipped, legal, user, design, or historical record; the coding result cannot retire its consumer'
                writer.writerow([path, row['git_blob_bytes'], row['audience'], member, action, basis])
    summary = {"baseline": BASE, "sessions": len(all_sessions), "tasks": scorecard["medians"], "winner": scorecard["winner"],
        "text_documents": len(docs), "never_explicitly_read": sum(not any(opened[g,p] for g in "ABC") for p in docs),
        "changed_text_files": {g: len(snapshots[g]["changed"]) for g in "ABC"}, "runs": runs}
    dump(OUT / "summary.json", summary)
    dump(OUT / 'interrupted.json', interrupted)
    for name in ["assignments.json", "registration.json", "snapshots.json", "scorecard.json", "summary.json", "runs.csv", "document-exposure.csv", "file-disposition.csv", "pregrade-audit.json", "interrupted.json"]:
        members[name] = OUT / name
    for f in (OUT / "inventory").glob("*"):
        if f.is_file():
            members["inventory/" + f.name] = f
    members["protocol.json"] = PROTOCOL
    members['reviewed-claims.tsv'] = PROTOCOL.parent / 'reviewed-claims.tsv'
    sensitivity = OUT / 'origin-sensitivity'
    if (sensitivity / 'result.json').exists():
        members['origin-sensitivity/protocol.json'] = PROTOCOL.with_name('origin-protocol.json')
        members['harness/origin_sensitivity.py'] = HERE / 'origin_sensitivity.py'
        for name in ['assignments.json', 'registration.json', 'pregrade-audit.json', 'result.json']:
            members['origin-sensitivity/' + name] = sensitivity / name
        for job in load(sensitivity / 'assignments.json'):
            folder = sensitivity / 'workers' / job['id']
            result = load(folder / 'result.json')
            score = load(folder / 'score.json')
            prefix = 'origin-sensitivity/runs/' + job['id'] + '/'
            members[prefix + 'transcript.jsonl'] = sensitivity / result['trace'] / 'trace.jsonl'
            members[prefix + 'submission.txt'] = folder / 'answer.txt'
            members[prefix + 'score.json'] = folder / 'score.json'
            if result['validSubmission']:
                for name in ['change.diff', 'artifact/pre-push', 'artifact/observations.json']:
                    members[prefix + name] = folder / name
                for name in ['input.json', 'trace.jsonl']:
                    members[prefix + 'judge/' + name] = sensitivity / score['judgeTrace'] / name
    for name in ['prune-agent.patch', 'prune-architecture.patch', 'prepare-prune.py', 'candidate-validation.json']:
        if (OUT / name).is_file():
            members[name] = OUT / name
    for name in ["experiment.py", "model_session.py", "probes.mjs", "inventory.py", "mixed-text.mjs", "skill-imports.mjs", "evidence.py", "verify_archive.py"]:
        members["harness/" + name] = HERE / name
    archive = OUT / "evidence.zip"
    with ZipFile(archive, "w", compression=ZIP_DEFLATED, compresslevel=7) as bundle:
        for name, f in sorted(members.items()):
            bundle.write(f, name)
        bundle.writestr("SHA256SUMS", "".join(digest(f.read_bytes()) + "  " + k + "\n" for k,f in sorted(members.items())))
    print(json.dumps({**{k: v for k,v in summary.items() if k != "runs"}, "archive_bytes": archive.stat().st_size}))


if __name__ == "__main__":
    main()
