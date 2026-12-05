"""Run from this repository with Python 3.11+, Git, Bun, Playwright and an authenticated Codex CLI."""
import argparse
import collections
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import random
import re
import statistics
import subprocess
import sys
import uuid

from model_session import invoke

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / ".cache/verification/agent-context-audit"
PROTOCOL = ROOT / "analysis/agent-context-audit/protocol.json"
P = json.loads(PROTOCOL.read_bytes())
BASE = P["baseline"]
DOC_EXT = {".md", ".mdx", ".mdc", ".markdown", ".rst", ".adoc", ".txt", ".rules"}
WORK = "Use repo_paths and repo_read to inspect the checkout as needed. Return the complete requested file as one fenced code block. Use no other tools. Your output will be applied and built by the caller."
JUDGE = "Grade the supplied anonymous diff and artifact observations. Return JSON with two booleans in criteria, in rubric order, and a short explanation in reason. Use no tools."


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load(path):
    return json.loads(path.read_bytes())


def digest(data):
    return hashlib.sha256(data).hexdigest()


def git(cwd, *args, data=None, env=None):
    return subprocess.run(["git", "-C", str(cwd), *args], input=data, env=env, check=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout


def paths(cwd, rev):
    return git(cwd, "ls-tree", "-rz", "--name-only", rev).decode().strip("\0").split("\0")


def document(path):
    return (Path(path).suffix.lower() in DOC_EXT or path.startswith(".agents/skills/")
            or Path(path).name in {"LICENSE", "NOTICE", ".cursorrules", ".clinerules"})


def common_source(path):
    f = Path(path)
    if path in {".husky/pre-commit", ".husky/pre-push", "package.json", "phaneris.identity.json", "eslint.config.mjs", "bunfig.toml"}:
        return True
    if path.startswith(".github/workflows/"):
        return f.suffix in {".yml", ".yaml"}
    if path.startswith("scripts/"):
        return f.suffix in {".ts", ".tsx", ".js", ".mjs", ".cjs", ".sh"}
    if not path.startswith(("packages/", "apps/")) or "/resources/" in path or "/docs/" in path:
        return False
    if f.name == "package.json" or (f.name.startswith("tsconfig") and f.suffix == ".json"):
        return True
    return f.suffix in {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css"}


def registered_system(clone, rev):
    root = git(clone, "show", rev + ":AGENTS.md").decode()
    roster = ""
    skill = ".agents/skills/coss/SKILL.md"
    if skill in paths(clone, rev):
        header = git(clone, "show", rev + ":" + skill).decode().split("---")[1].splitlines()
        fields = [line for line in header if line.startswith(("name: ", "description: "))]
        if len(fields) != 2:
            raise ValueError("Unexpected skill header format")
        roster = "\nAvailable repository skill at " + skill + "\n" + "\n".join(fields)
    return WORK + "\nRepository instructions from AGENTS.md\n" + root + roster


def prepare():
    OUT.mkdir(parents=True, exist_ok=True)
    store = OUT / "snapshots.git"
    if not store.exists():
        git(ROOT, "clone", "--bare", "--shared", "--no-tags", str(ROOT), str(store))
    baseline = paths(store, BASE)
    docs = {p for p in baseline if document(p)}
    trees = {}
    for group in "ABC":
        env = dict(os.environ, GIT_WORK_TREE=str(OUT), GIT_INDEX_FILE=str(OUT / ("index-" + group)))
        git(store, "read-tree", BASE, env=env)
        if group != "A":
            keep = {p for p in docs if group == "B" and any(
                p.startswith(k) if k.endswith("/") else p == k for k in P["domainPaths"])}
            remove = sorted(docs - keep - {"AGENTS.md"})
            git(store, "update-index", "-z", "--index-info", env=env,
                data=b"".join(b"0 " + b"0" * 40 + b"\t" + p.encode() + b"\0" for p in remove))
            root_text = P["domainRoot" if group == "B" else "minimalRoot"] + "\n"
            blob = git(store, "hash-object", "-w", "--stdin", data=root_text.encode()).strip().decode()
            git(store, "update-index", "--cacheinfo", "100644,{},AGENTS.md".format(blob), env=env)
            if group == "B":
                for path, headings in P["domainSections"].items():
                    original = git(store, "show", BASE + ":" + path).decode()
                    sections = re.split(r"(?m)(?=^## )", original)
                    selected = [s for s in sections if s.splitlines() and s.splitlines()[0].removeprefix("## ") in headings]
                    if len(selected) != len(headings):
                        raise ValueError("Domain section no longer resolves: " + path)
                    blob = git(store, "hash-object", "-w", "--stdin", data="".join(selected).encode()).strip().decode()
                    git(store, "update-index", "--cacheinfo", "100644," + blob + "," + path, env=env)
        tree = git(store, "write-tree", env=env).strip().decode()
        ref = "refs/heads/condition-" + group
        old = subprocess.run(["git", "-C", str(store), "rev-parse", "--verify", ref], capture_output=True)
        if old.returncode == 0 and git(store, "rev-parse", ref + "^{tree}").strip().decode() == tree:
            commit = old.stdout.strip().decode()
        else:
            commit = git(store, "-c", "user.name=Experiment", "-c", "user.email=experiment@localhost",
                         "commit-tree", tree, "-m", "Experiment snapshot").strip().decode()
            git(store, "update-ref", ref, commit)
        changed = git(store, "diff", "--name-only", "--no-renames", "-z", BASE, commit).decode().split("\0")
        expected = set() if group == "A" else set(remove) | {"AGENTS.md"}
        if group == "B":
            expected.update(P["domainSections"])
        if set(p for p in changed if p) != expected:
            raise ValueError("Treatment tree does not have exactly its registered text delta")
        trees[group] = {"commit": commit, "tree": tree, "changed": [p for p in changed if p]}
    dump(OUT / "snapshots.json", trees)
    c = paths(store, trees["C"]["commit"])
    assert [p for p in c if document(p)] == ["AGENTS.md"]
    assert not any(common_source(p) for p in c if p.startswith(("docs/", "analysis/", ".agents/", ".impeccable/")))
    frozen = {file.name: digest(file.read_bytes()) for file in
              (PROTOCOL, HERE / "model_session.py", HERE / "probes.mjs", Path(__file__))}
    lock = OUT / "registration.json"
    if lock.exists() and load(lock) != frozen:
        raise ValueError("Preregistered experiment files changed. Do not mix trials.")
    if not lock.exists():
        dump(lock, frozen)
    plan = OUT / "assignments.json"
    if not plan.exists():
        dump(plan, [{"id": uuid.uuid4().hex, "task": item.split(":")[0], "group": item.split(":")[1]}
                    for item in P["procedure"]["order"]])


def worker(job):
    folder = OUT / "workers" / job["id"]
    done = folder / "result.json"
    if done.exists():
        return
    store = OUT / "snapshots.git"
    commit = load(OUT / "snapshots.json")[job["group"]]["commit"]
    folder.mkdir(parents=True, exist_ok=True)
    clone = folder / "checkout"
    task = P["tasks"][job["task"]]
    if not clone.exists():
        git(ROOT, "clone", "--shared", "--no-tags", "--no-checkout", str(store), str(clone))
        git(clone, "sparse-checkout", "set", "--no-cone", "/" + task["path"])
        git(clone, "checkout", "--detach", commit)
    if git(clone, "status", "--porcelain") or git(clone, "rev-parse", "HEAD").decode().strip() != commit:
        raise ValueError("Replicate must start on the expected clean commit")
    names = paths(clone, "HEAD")
    readable = [p for p in names if document(p) or common_source(p)]
    system = registered_system(clone, "HEAD")
    attempt = folder / ("session-" + uuid.uuid4().hex)
    answer = invoke(attempt, P["models"]["worker"], task["request"], system, clone, readable)
    (folder / "answer.txt").write_text(answer, encoding="utf-8")
    matches = re.findall(r"^\x60{3}[^\n]*\n(.*?)^\x60{3}\s*$", answer, re.M | re.S) if answer else []
    # Opening fences cannot consume another line; accept exactly one complete file.
    if len(matches) != 1:
        dump(done, {"validSubmission": False, "trace": str(attempt.relative_to(OUT))})
        return
    target = clone / task["path"]
    target.write_bytes((matches[0].rstrip("\r\n") + "\n").encode())
    patch = git(clone, "diff", "--no-color", "--no-ext-diff", "--", task["path"]).decode()
    patch = "\n".join(line for line in patch.splitlines() if not line.startswith("index ")) + "\n"
    (folder / "change.diff").write_text(patch, encoding="utf-8")
    dump(done, {"validSubmission": True, "trace": str(attempt.relative_to(OUT))})


def grade(job):
    folder = OUT / "workers" / job["id"]
    target = P["tasks"][job["task"]]
    result = load(folder / "result.json")
    if (folder / "score.json").exists():
        return
    if not result["validSubmission"]:
        dump(folder / "score.json", {"probes": [False] * 8, "criteria": [False] * 2, "total": 0})
        return
    product = folder / "artifact"
    product.mkdir(exist_ok=True)
    subprocess.run(["bun", str(HERE / "probes.mjs"), job["task"],
                    str(folder / "checkout" / target["path"]), str(product)], check=True, cwd=ROOT)
    observed = load(product / "observations.json")
    patch = (folder / "change.diff").read_text(encoding="utf-8")
    payload = json.dumps({"task": target["request"], "rubric": target["judge"],
                          "diff": patch, "artifact": observed}, ensure_ascii=False)
    if re.search(r"(?<![a-z0-9])[0-9a-f]{32,40}(?![a-z0-9])", payload, re.I) or str(OUT) in payload:
        raise ValueError("Blind packet contains identifying metadata")
    review = folder / ("judge-" + uuid.uuid4().hex)
    answer = invoke(review, P["models"]["judge"], payload, JUDGE)
    (review / "answer.txt").write_text(answer, encoding="utf-8")
    match = re.search(r"\{.*\}", answer, re.S)
    judged = json.loads(match.group()) if match else {}
    votes = judged.get("criteria")
    if not isinstance(votes, list) or len(votes) != 2 or not all(type(v) is bool for v in votes):
        raise ValueError("Judge did not return two binary grades")
    checks = observed["passed"]
    dump(folder / "score.json", {"probes": checks, "criteria": votes, "reason": judged.get("reason"),
                                  "judgeTrace": str(review.relative_to(OUT)), "total": sum(checks) + sum(votes)})


def audit_before_grading(jobs):
    store = OUT / "snapshots.git"
    snaps = load(OUT / "snapshots.json")
    threads = set()
    audit = []
    for job in jobs:
        g = job["group"]
        rev = snaps[g]["commit"]
        names = paths(store, rev)
        permitted = [p for p in names if document(p) or common_source(p)]
        trace_path = OUT / load(OUT / "workers" / job["id"] / "result.json")["trace"] / "trace.jsonl"
        trace = [json.loads(l) for l in trace_path.read_bytes().splitlines()]
        thread = next(v["thread"] for v in trace if v["kind"] == "session")
        assert thread not in threads
        threads.add(thread)
        saved = next(e["messages"] for e in trace if e["kind"] == "native-context")
        assert {m["text"] for m in saved if "text" in m} == {registered_system(store, rev), P["tasks"][job["task"]]["request"]}
        for e in trace:
            if e["kind"] == "list":
                assert e["result"] == [p for p in permitted if e["query"] in p.lower()][:120]
            if e["kind"] == "read":
                path = e["path"]
                assert path in permitted
                if g == "C":
                    assert path == "AGENTS.md" or common_source(path)
                blob = git(store, "show", rev + ":" + path).decode("utf-8", "replace")
                value = "\n".join(blob.splitlines()[e["start"] - 1:e["start"] + 179])[:14000]
                assert value == e["text"] and digest(value.encode()) == e["sha256"]
        audit.append({"run": job["id"], "thread": thread, "transcriptSha256": digest(trace_path.read_bytes()), "passed": True})
    assert len(threads) == 18
    dump(OUT / "pregrade-audit.json", audit)


def report(jobs):
    cells = collections.defaultdict(list)
    exposures = {}
    for job in jobs:
        folder = OUT / "workers" / job["id"]
        score = load(folder / "score.json")
        trace = OUT / load(folder / "result.json")["trace"] / "trace.jsonl"
        events = [json.loads(line) for line in trace.read_bytes().splitlines()]
        reads = [e["path"] for e in events if e["kind"] == "read" and e["characters"]]
        cells[(job["task"], job["group"])].append(score["total"])
        exposures[job["id"]] = {"task": job["task"], "condition": job["group"], **score,
            "injected": ["AGENTS.md"] + ([".agents/skills/coss/SKILL.md (frontmatter)"] if job["group"] == "A" else []),
            "opened": sorted(set(reads)), "listedOnly": sorted({p for e in events if e["kind"] == "list" for p in e["result"]} - set(reads))}
    medians = {g: {t: statistics.median(cells[t, g]) for t in P["tasks"]} for g in "ABC"}
    winner = "C"
    for g in "BA":
        deltas = [medians[g][t] - medians[winner][t] for t in P["tasks"]]
        if min(deltas) >= 0 and statistics.mean(deltas) >= 2:
            winner = g
    dump(OUT / "scorecard.json", {"medians": medians, "winner": winner, "runs": exposures})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("step", choices=["prepare", "health", "workers", "judge", "report"])
    parser.add_argument("--jobs", type=int, default=1)
    args = parser.parse_args()
    if args.step == "health":
        f = OUT / ("health-" + uuid.uuid4().hex)
        print(invoke(f, P["models"]["worker"], "Reply with OK.", "Reply with OK. Use no tools."))
    else:
        prepare()
        jobs = load(OUT / "assignments.json")
        if args.step == "judge":
            if not all((OUT / "workers" / j["id"] / "result.json").exists() for j in jobs):
                sys.exit("All workers must finish before blind grading.")
            audit_before_grading(jobs)
            random.SystemRandom().shuffle(jobs)
        if args.step in {"workers", "judge"}:
            with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
                for _ in pool.map(worker if args.step == "workers" else grade, jobs):
                    pass
        if args.step == "report":
            report(jobs)
