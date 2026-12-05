"""A fresh, read-only Codex app-server session with two Git-blob tools and no filesystem environment."""
import hashlib
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import tempfile
import threading


def invoke(folder, model, prompt, system, repo=None, readable=()):
    folder.mkdir(parents=True, exist_ok=False)
    allow = frozenset(readable)
    trace = folder / "trace.jsonl"
    def record(event):
        with trace.open("a", encoding="utf-8") as log:
            log.write(json.dumps(event, ensure_ascii=False) + "\n")
    def spec(name, description, properties, required):
        return {"type": "function", "name": name, "description": description, "deferLoading": False,
                "inputSchema": {"type": "object", "properties": properties, "required": required, "additionalProperties": False}}
    tools = [] if repo is None else [
        spec("repo_paths", "Find up to 120 repository paths containing the given substring, case insensitive.",
             {"query": {"type": "string"}}, ["query"]),
        spec("repo_read", "Read up to 180 lines or 14000 characters of a pinned repository text file (line numbers start at 1).",
             {"path": {"type": "string"}, "start": {"type": ["integer", "null"]}}, ["path", "start"]),
    ]
    def call(name, args):
        if name == "repo_paths":
            query = args["query"].lower()
            matches = [p for p in readable if query in p.lower()][:120]
            record({"kind": "list", "query": query, "result": matches})
            return json.dumps(matches, ensure_ascii=False)
        if name != "repo_read":
            raise ValueError("Unexpected native tool: " + name)
        path = args["path"]
        if path not in allow:
            record({"kind": "denied", "path": path})
            return "No such readable file."
        start = max(1, args.get("start") or 1)
        blob = subprocess.check_output(["git", "-C", str(repo), "show", "HEAD:" + path]).decode("utf-8", "replace")
        body = "\n".join(blob.splitlines()[start - 1:start + 179])[:14000]
        record({"kind": "read", "path": path, "start": start, "characters": len(body),
                "sha256": hashlib.sha256(body.encode()).hexdigest(), "text": body})
        return body

    (folder / "input.json").write_text(json.dumps({"model": model, "system": system, "user": prompt}, ensure_ascii=False), encoding="utf-8")
    # Child-only profile. The credential store stays with its signed-in OS user.
    # The link is outside the checkout/evidence, inaccessible to the tool API, and removed on exit.
    signed_in = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex"))
    with tempfile.TemporaryDirectory(prefix="phaneris-context-session-", ignore_cleanup_errors=True) as tmp:
        profile = Path(tmp)
        auth = profile / "auth.json"
        try:
            os.symlink(signed_in / "auth.json", auth)
        except OSError:
            os.link(signed_in / "auth.json", auth)
        try:
            neutral = profile / "empty"
            neutral.mkdir()
            disabled = list((Path.home() / ".agents/skills").glob("*/SKILL.md"))
            disabled += [profile / "skills/.system" / s / "SKILL.md" for s in ("imagegen", "openai-docs", "skill-creator", "skill-installer")]
            env = dict(os.environ, CODEX_HOME=str(profile))
            args = [shutil.which("codex"), "app-server", "--stdio", "--enable", "skip_host_skill_discovery",
                    "--disable", "apps", "--disable", "shell_tool", "--disable", "memories", "--disable", "skill_search",
                    "-c", 'web_search="disabled"', "-c", "project_doc_max_bytes=0", "-c", "skills.bundled.enabled=false",
                    "-c", "skills.config=[" + ",".join("{path=" + json.dumps(str(p)) + ",enabled=false}" for p in disabled) + "]"]
            with (folder / "runtime.log").open("wb") as err:
                proc = subprocess.Popen(args, cwd=neutral, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=err)
                inbox = queue.Queue()
                def reader():
                    for line in proc.stdout:
                        inbox.put(json.loads(line))
                    inbox.put(None)
                threading.Thread(target=reader, daemon=True).start()
                def send(obj):
                    proc.stdin.write((json.dumps(obj) + "\n").encode())
                    proc.stdin.flush()
                def receive():
                    item = inbox.get(timeout=240)
                    if item is None:
                        raise RuntimeError("Model process closed before completing the turn")
                    return item
                def request(i, method, params):
                    send({"id": i, "method": method, "params": params})
                    while True:
                        item = receive()
                        if item.get("id") == i:
                            if "error" in item:
                                raise RuntimeError(item["error"])
                            return item["result"]
                try:
                    request(1, "initialize", {"clientInfo": {"name": "context-evaluation", "title": "Context evaluation", "version": "1"},
                                               "capabilities": {"experimentalApi": True}})
                    send({"method": "initialized"})
                    r = request(2, "thread/start", {"model": model, "allowProviderModelFallback": False,
                        "cwd": str(neutral), "environments": [], "selectedCapabilityRoots": [], "dynamicTools": tools,
                        "sandbox": "read-only", "approvalPolicy": "never", "ephemeral": False, "baseInstructions": system})
                    tid = r["thread"]["id"]
                    if r.get("model", model) != model:
                        raise RuntimeError("Worker or judge model changed")
                    record({"kind": "session", "thread": tid, "model": model})
                    record({"kind": "system", "model": model, "content": [system]})
                    request(3, "turn/start", {"threadId": tid, "environments": [], "effort": "medium",
                                              "input": [{"type": "text", "text": prompt}]})
                    answers = {}
                    while True:
                        event = receive()
                        method = event.get("method")
                        params = event.get("params", {})
                        if "id" in event and method:
                            if method != "item/tool/call" or repo is None:
                                raise RuntimeError("Unexpected tool or approval: " + method)
                            text = call(params["tool"], params["arguments"])
                            send({"id": event["id"], "result": {"success": True, "contentItems": [{"type": "inputText", "text": text}]}})
                        elif method == "item/completed":
                            item = params["item"]
                            if item["type"] == "agentMessage":
                                answers[item["id"]] = (item.get("phase"), item["text"])
                                record({"kind": "assistant-message", "item": item["id"], "phase": item.get("phase"), "text": item["text"]})
                            elif item["type"] not in {"userMessage", "reasoning", "dynamicToolCall", "plan"}:
                                raise RuntimeError("Unattributed tool: " + item["type"])
                        elif method == "thread/tokenUsage/updated":
                            record({"kind": "usage", "tokens": params.get("tokenUsage")})
                        elif method == "turn/completed":
                            if params["turn"]["status"] != "completed":
                                raise RuntimeError(params["turn"].get("error"))
                            break
                    # Read the actual model-facing session items, not just the requested configuration.
                    rolls = list(profile.glob("sessions/**/*" + tid + "*.jsonl"))
                    if len(rolls) != 1:
                        raise RuntimeError("Missing native rollout")
                    raw = [json.loads(l) for l in rolls[0].read_bytes().splitlines()]
                    context = []
                    for row in raw:
                        if row["type"] != "response_item":
                            continue
                        item = row["payload"]
                        if item.get("type") == "message" and item.get("role") in {"developer", "user"}:
                            for c in item["content"]:
                                text = c.get("text", "")
                                if text not in (system, prompt) and not text.startswith(("<permissions instructions>", "<environment_context>", "<multi_agent_", "<developer_context>")):
                                    raise RuntimeError("Unexpected injected context: " + text[:65])
                                if text not in (system, prompt) and ("<skills_instructions>" in text or "AGENTS.md instructions" in text):
                                    raise RuntimeError("Ambient instructions leaked")
                                context.append({"role": item["role"], "text": text} if text in (system, prompt) else
                                    {"role": item["role"], "platformBlock": text.split(">")[0] + ">",
                                     "sha256": hashlib.sha256(text.encode()).hexdigest()})
                    if prompt not in [c.get("text") for c in context] or system not in [c.get("text") for c in context]:
                        raise RuntimeError("Could not attest to complete registered context")
                    record({"kind": "native-context", "messages": context})
                    finals = [text for phase, text in answers.values() if phase == "final_answer"]
                    final = finals[-1] if finals else next((text for phase, text in reversed(list(answers.values())) if not phase), "")
                    record({"kind": "response", "text": final})
                    return final
                finally:
                    proc.stdin.close()
                    try:
                        proc.wait(timeout=4)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()
        finally:
            auth.unlink(missing_ok=True)
