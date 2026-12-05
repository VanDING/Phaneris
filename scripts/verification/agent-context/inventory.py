"""Index the pinned Git objects and separately describe pre-existing working-tree documents."""
import collections
import csv
import hashlib
import json
import re
import subprocess
from pathlib import Path

from experiment import BASE, OUT, ROOT, document, git

LEDGER = OUT / "inventory"
POLICIES = {"AGENTS.md", "apps/electron/resources/AGENTS.md", "packages/core/CLAUDE.md", "packages/shared/CLAUDE.md"}
HISTORY = ("analysis/", "docs/archive/", "docs/verification/results/", "apps/electron/resources/release-notes/")
RUNTIME = "apps/electron/resources/docs/"
SOURCES = {".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs", ".sh", ".yml", ".json"}


def audience(p):
    name = Path(p).name
    if p in POLICIES or p.startswith(".agents/"):
        return "development-instruction"
    if name in {"LICENSE", "NOTICE", "SECURITY.md", "TRADEMARK.md", "CODE_OF_CONDUCT.md"} or re.search("license|attribution|third-party-notices", p, re.I):
        return "legal-or-public-policy"
    if p.startswith(RUNTIME):
        return "shipped-agent-reference"
    if p.startswith("apps/electron/src/renderer/docs/guide/"):
        return "in-app-user-guide"
    if name in {'.gitignore', '.gitattributes', '.editorconfig', '.prettierignore', 'bunfig.toml'} or name.startswith(('eslint.config.', '.prettierrc')) or "/eslint-rules/" in p or p.startswith(("scripts/eslint-rules/", ".husky/", ".github/workflows/")):
        return "executable-rule-or-rule-test"
    if name.startswith("tsconfig") or p.startswith(("scripts/check-", "scripts/audit-")):
        return "executable-rule-or-rule-test"
    if p.startswith(("packages/shared/src/prompts/", "packages/pi-agent-server/src/prompts/")) or re.search(r"(?:system-prompt|tool-defs|capability-guidance|resident-role)\.[cm]?tsx?$", p):
        return "runtime-prompt-source"
    if p.startswith(HISTORY):
        return "historical-evidence" if document(p) else "archive-asset"
    if p.startswith("docs/architecture/"):
        return "architecture-decision"
    if p.startswith(("docs/design/", "docs/prototypes/")):
        return "design-record" if document(p) else "design-asset"
    if p.startswith(("docs/verification/", "docs/process/", "docs/dependencies/", "scripts/verification/")) and document(p):
        return "verification-or-process-record"
    if document(p) or p.startswith((".github/ISSUE_TEMPLATE/", ".impeccable/")):
        return "maintainer-or-user-reference"
    return "other-tracked-file"


def blobs(entries):
    cmd = subprocess.Popen(["git", "-C", str(ROOT), "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    for path, oid, size in entries:
        cmd.stdin.write((oid + "\n").encode())
        cmd.stdin.flush()
        meta = cmd.stdout.readline().split()
        if len(meta) != 3 or int(meta[2]) != size:
            raise ValueError(path)
        data = cmd.stdout.read(size)
        if cmd.stdout.read(1) != b"\n":
            raise ValueError("Invalid Git blob frame")
        yield path, data.decode("utf-8-sig", errors="replace")
    cmd.stdin.close()
    if cmd.wait():
        raise RuntimeError("Git object reader failed")


def spans(text):
    lines = text.splitlines()
    idx, heading = 0, ""
    block = re.compile(r"^\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|[|]|\x60{3}|~{3})")
    while idx < len(lines):
        first = idx
        s = lines[idx].strip()
        idx += 1
        if not s or re.fullmatch(r"[-|: +]+", s):
            continue
        if s.startswith("#"):
            heading = s.lstrip("# ").strip()
            if re.search(r"must|do not|never |only |不能|不得|禁止|必须|始终|只允许|不要|不等于|不应|只由", heading, re.I):
                yield first + 1, idx, heading, "heading-claim", heading
            continue
        if s.startswith(("\x60\x60\x60", "~~~")):
            mark = s[:3]
            while idx < len(lines) and not lines[idx].strip().startswith(mark):
                idx += 1
            idx = min(idx + 1, len(lines))
            yield first + 1, idx, heading, "example", "\n".join(lines[first:idx])
            continue
        if s.startswith("|"):
            header = idx < len(lines) and re.fullmatch(r"[|:\s-]+", lines[idx])
            yield first + 1, idx, heading, "table-header" if header else "table-row", s
            continue
        while idx < len(lines) and lines[idx].strip() and not block.match(lines[idx]):
            idx += 1
        para = re.sub(r"^(\d+)[.)]\s+", r"(\1) ", " ".join(line.strip() for line in lines[first:idx]))
        # Keep code spans and URLs intact. A span location is the enclosing source paragraph.
        parts = re.split(r"(\x60[^\x60]+\x60|https?://[^\s)<>]+)", para)
        for i in range(0, len(parts), 2):
            parts[i] = re.sub(r"([。！？；]|[.!?;](?=\s+[A-Z\u4e00-\u9fff]))", r"\1\0", parts[i])
        for sentence in "".join(parts).split("\0"):
            if sentence.strip():
                yield first + 1, idx, heading, "prose", sentence.strip()


def main():
    LEDGER.mkdir(parents=True, exist_ok=True)
    entries = []
    for line in git(ROOT, "ls-tree", "-rlz", BASE).split(b"\0"):
        if line:
            meta, name = line.split(b"\t", 1)
            _, kind, oid, size = meta.split()
            if kind == b"blob":
                entries.append((name.decode(), oid.decode(), int(size)))
    paths = {p for p, _, _ in entries}
    by_name = collections.defaultdict(list)
    symbols = collections.defaultdict(set)
    scripts = json.loads(git(ROOT, "show", BASE + ":package.json"))["scripts"]
    for p in paths:
        by_name[Path(p).name].append(p)
    for p, txt in blobs([e for e in entries if Path(e[0]).suffix in SOURCES and e[0].startswith(("apps/", "packages/", "scripts/"))
                          and e[2] < 1_500_000 and "/__tests__/" not in e[0]]):
        for symbol in re.findall(r"\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|type|const|class|interface|enum)\s+([A-Za-z_$]\w*)", txt):
            symbols[symbol].add(p)
    def references(s):
        found = set()
        for cmd in re.findall(r"\bbun\s+(?:run\s+)?([\w:-]+)", s):
            if cmd in scripts:
                found.add("package.json#scripts." + cmd)
        for token in re.findall(r"[\w@./-]+\.(?:[cm]?[jt]sx?|json|ya?ml|sh|css)(?=[^a-zA-Z]|$)", s):
            path = token.lstrip("./")
            if path in paths:
                found.add(path)
            elif len(by_name.get(Path(path).name, [])) == 1:
                found.add(by_name[Path(path).name][0])
        for name in re.findall(r"\x60([A-Za-z_$]\w+)(?:\(\))?\x60", s):
            if len(symbols[name]) == 1:
                found.update(symbols[name])
        return sorted(found)

    def classify(p, n, heading, kind, s, refs):
        if kind == "table-header" or re.fullmatch(r"[\s>*_`~—\-+.,;:|()\d、。；：]+", s):
            return "not-a-claim", "structure", "Table column label, item marker or delimiter."
        if re.fullmatch(r"\s*[-* ]*(?:\[[^\]]*\]\([^)]*\)[\s/·•、]*)+[.。]?", s):
            return "not-a-claim", "locator", "Document link or navigation."
        if p == "AGENTS.md":
            if "origin/main" in s and "without naming" in s:
                return "judgment", "reviewed", "The remote intended by an ambiguous human request is not observable by Git."
            if "--no-verify" in s:
                return "judgment", "reviewed", "A client can disable a client-side hook before it is invoked. Branch protection is independently administered."
            if heading == "Testing" and "produce a verifiable" in s:
                return "enforceable", "reviewed", "scripts/verification/verification-artifacts.ts writes workflow evidence; the CI artifact upload requires a file."
            if heading == "Testing" and n in {48, 49}:
                return "enforceable", "partial", "Type inputs after validation. scripts/check-governance-boundaries.ts checks selected boundaries; it cannot prove every repeated check is redundant."
            if heading == "Testing":
                return "judgment", "reviewed", "Authoring order and project-level tradeoffs are not reliably observable from a final diff."
            if "pre-push" in s and "validation" in s:
                return "restates", "reviewed", ".husky/pre-push and package.json#scripts.validate:ci own the check list."
            if heading in {"Git remotes", "Tags"}:
                return "enforceable", "reviewed", "Git hook arguments, ref updates and fetch configuration are observable. Remote intent and provenance still need separate review."
        if p == "packages/core/CLAUDE.md" and heading in {"Purpose", "Commands", "Source of truth"}:
            return "restates", "reviewed", "packages/core/package.json and packages/core/src/index.ts"
        if p == "packages/shared/CLAUDE.md" and "lint:i18n:staged" in s:
            return "enforceable", "contradicted", ".husky/pre-commit runs parity and sorted. package.json runs coverage in validate:ci."
        if p.endswith("/references/primitives/button.md") and "icon-xs" in s:
            return "enforceable", "contradicted", "packages/ui/src/components/ui/Button.tsx exposes icon but not icon-xs, icon-sm or icon-lg."
        if p.startswith(".agents/skills/"):
            if re.search("When (?:NOT )?to use|Principles for agent output|Out of scope|What this skill is for|Usage workflow", heading, re.I):
                return "judgment", "section-triage", "Component choice, scope or authoring workflow. Equivalence was tested at bundle level."
            if re.search(r"\bprefer\b|\bwhen needed\b|\bif needed\b", s, re.I):
                return "judgment", "section-triage", "A UI composition preference. Validate the chosen control in its actual form or host."
            if re.search("particle references|More examples|Source of truth|discovery|High-risk primitives", heading, re.I):
                return "enforceable", "reference-only", "A locator for a vendor example or document. Availability can be checked separately from local compatibility."
            return "enforceable", "section-triage", "Check imports/props against the installed component; check interaction, accessibility and layout in a rendered fixture. No deletion proof from this label."
        if p == "packages/core/CLAUDE.md":
            if heading == "Hard rules" and "downstream" not in s:
                return "judgment", "reviewed", "Dependency weight, stability and a justified runtime need are design choices."
            return "enforceable", "owner-located", "packages/core/src/types/message.ts and package.json#scripts.typecheck:all; confirm the precise consumer behavior."
        if p == "packages/shared/CLAUDE.md":
            if re.search(r"prefer|where possible|concise|ideal|shorter synonyms|when (?:appropriate|needed)", s, re.I):
                return "judgment", "section-triage", "Readability, choice of wording or compatibility tradeoff."
            if heading == "Key folders" or heading in {"Commands", "Source of truth"}:
                return "restates", "owner-located", "packages/shared/package.json exports and the corresponding src directory."
            if re.search("i18n|locale|translat|naming convention|^Rules$|^Validation$|language persistence", heading, re.I):
                return "enforceable", "owner-located", "scripts/check-i18n-parity.ts, scripts/check-i18n-coverage.ts, scripts/sort-locales.ts, packages/shared/src/i18n/. These check different properties."
            if "queryLlm" in heading:
                return "enforceable", "owner-located", "packages/shared/src/agent/__tests__/pi-query-llm.test.ts and packages/shared/src/agent/pi-agent.ts."
            return "enforceable", "section-triage", "Behavior of a shared package subsystem. Locate its implementation and probe independently before treating this as covered."
        if p == "apps/electron/resources/AGENTS.md":
            if heading.startswith("Why "):
                return "judgment", "reviewed", "Product rationale for refreshing bundled defaults."
            if heading == "Release Notes Authoring" and re.search(r"tone|depth|relevant section", s, re.I):
                return "judgment", "reviewed", "Editorial choice for published release notes."
            if heading == "Release Notes Authoring":
                return "enforceable", "owner-located", "scripts/check-versions.ts and packages/shared/src/release-notes/. Filename and version policy can be probed; authorship cannot."
            return "enforceable", "owner-located", "scripts/generate-icons.ts, apps/electron/scripts/copy-assets.ts and scripts/generate-theme-contract.ts own distinct generated outputs."
        if p == "docs/architecture/session-snapshot-reads.md" and n > 3:
            if "Old application binaries" in s or "not bulk-migrated" in s:
                return "judgment", "reviewed", "Compatibility and migration policy also serves operators."
            return "enforceable", "owner-located", "packages/shared/src/protocol/session-read.ts, packages/server-core/src/sessions/session-history-page.ts, packages/server-core/src/transport/__tests__/session-read.test.ts, packages/shared/src/sessions/__tests__/snapshot-storage.test.ts"
        if p == "docs/architecture/rpc-workspace-scope.md" and n > 3:
            if "deployment model" in s or "authorization boundary" in s:
                return "judgment", "reviewed", "Deployment trust model has an independent human audience."
            return "enforceable", "owner-located", "packages/server-core/src/handlers/rpc/sessions.ts, packages/server-core/src/handlers/rpc/tasks.ts, scripts/verification/workspace-scope-workflow.ts and task-publish-boundary-workflow.ts"
        if re.match(r"^(?:[>* -]*(?:Status|状态)\s*[:：]|date\s*[:：]|日期\s*[:：])", s, re.I):
            return "enforceable", "metadata-only", "Status vocabulary and index reachability are checked by scripts/check-docs.ts. A declared status alone does not verify implementation."
        if kind == "example":
            return "enforceable", "candidate", "Executable example or literal fixture; verify its intended runtime before deletion."
        judgment = re.search(r"优先|权衡|建议|提议|备选|偏好|理由|为什么|愿景|目标是|(?:\bprefer\b|\btrade-?off|\brecommend|\brationale|when appropriate|if needed|where possible)", s, re.I)
        constraint = re.search(r"必须|不得|禁止|只能|应当|不允许|始终|校验|拒绝|至少|不能|需要保证|\b(?:must|never|always|only|rejects?|fails?|validate|ensure|cannot|required)\b", s, re.I)
        if judgment:
            return "judgment", "candidate", "Design or process choice; review the rationale in the source."
        if constraint:
            return "enforceable", "candidate", "Candidate input/output or source invariant. A mention of a symbol is not proof of coverage."
        if refs:
            return "restates", "candidate", "A matching source or manifest was located. Verify the asserted behavior."
        if re.search(r"设计取舍|设计目标|理由|愿景|前提|代价|方向选择|不在.{0,10}范围|不纳入|未采纳|取舍|非目标|体验目标|产品定位|暂缓|推迟|tradeoff|trade-off|out of scope|non-goal|user intent|design intent|rationale", s, re.I):
            return "judgment", "candidate", "Product scope, rationale or preference. Preserve the reason if it still governs work."
        # A behavior can be testable even when no existing implementation or assertion has been established.
        if re.search(r"返回|显示|保存|写入|读取|恢复|创建|生成|报错|抛出|输出|输入|导入|导出|支持|变更|超时|取消|调用|关停|切换|同步|加载|接收|渲染|失败时|持久化|仅当|计数|拒绝|更新|缺失时|不再|生效|丢弃|按下|点击|\b(?:returns?|shows?|renders?|saves?|writes?|reads?|records?|falls? back|creates?|emits?|raises?|loads?|calls?|updates?|accepts?|publishes?|enables?|disables?|persists?|restores?|maps to|supports?|click|selects?|run|installs?|displays?)\b", s, re.I):
            return "enforceable", "observable-candidate", "The span describes an action, input or output. No independent proof that an existing check enforces it."
        if re.search(r"^\s*(?:[-*>]\s*)?(?:https?://\S+|\[[^\]]+\]\([^)]+\))\s*[.。]?$", s):
            return "not-a-claim", "locator", "Reference only."
        if audience(p) in {"historical-evidence", "verification-or-process-record", "legal-or-public-policy"}:
            return "outside-taxonomy", "record-to-review", "Recorded event, run output, legal term or unverified historical claim. The development exercise does not establish a replacement."
        if re.search(r"用户在.{0,18}说了什么|访谈|外部.{0,8}(?:调研|工具)|observed results|benchmarks?", heading, re.I) or s.startswith(('> "', '> “', '> 「')):
            return "outside-taxonomy", "quoted-evidence", "Attributed observation or external account rather than a repository instruction."
        if re.search(r"建议|愿景|判断|需要决定|取舍|选择理由|比较|用户意图|体验目标|产品边界|目标与|目标和|非目标|设计原则|产品方向|为什么|rationale|motivation|principles|when (?:not )?to |trade.off|choice|decision criteria|priorit", heading, re.I):
            return "judgment", "section-candidate", "The author places this statement in a decision, rationale or product-priority section. Verify individual wording before retaining."
        if re.search(r"[不未](?:可|会|触发|改|重|影响|代表|要求|执行|默认|出现|得|保证)|不能|禁止|不等于|不参与|不要|保留|合并|归属|归[各到于]|复用|展开|收敛|退回|回执|准入|隔离|计算|一致|有效|切片|捕获|路由|启动|读写|冲突|覆盖|失效|延迟|重启|撤回|匹配|包含|使用|移除|限制|唯一|最大|最小|校准|允许|队列|按钮|可见|字段|并发|迁移|对应|内置|交互|工作区|选项|表单|绑定|提交|触发|删除|配置|数据源|\b(?:can|cannot|may|requires?|contains?|uses?|owns?|handles?|becomes?|replaces?|remains?|belongs?|prevents?|available|enabled|disabled|state|field|schema|component|setting|button|default|entries|limit|bound(?:ed|ary)|access|fails?|value|behavior|layout|maps?)\b", s, re.I):
            return "enforceable", "observable-candidate", "A state, boundary, mapping, input or user-visible outcome can be given a fixture. No coverage or equivalence is implied."
        if re.search(r"职责|协议|边界|当前代码|数据结构|状态|生命周期|恢复|工作流|阶段|验收|接口|测试|模块|操作|机制|所有者|持久化|并发|兼容|进入条件|能力|落点|归属|规则|入口|配置|安装|参数|动作|映射|调度|边界|\b(?:api|contract|rules?|scope|fields?|semantics|options?|usage|architecture|workflow|integration|examples?|how to|configuration|operations?|troubleshooting|compatibility|components?)\b", heading, re.I):
            return "enforceable", "section-candidate", "Contract, configuration or operating procedure by section. An executable acceptance condition is still needed."
        if re.search(r"原话|原文摘|当时|访谈|验收记录|第三方评估|发布公告|实测时间|^\s*[-*]?\s*日期[：:]|\b(?:reported|reported by|observed on|released in)\b", s, re.I):
            return "outside-taxonomy", "attribution-candidate", "Historical attribution or dated observation; consult the underlying record."
        if re.search(r"只有|不必|按需|可见|看见|显示|展示|不[提供占含受做清复]|复用|独立|按.+排序|执行|工具|任务|消息|模型|回合|权限|版本|缓存|原子|保存|去重|选中|界面|页面|回路|继续负责|包括|主线|账本|标签|诊断|停留|返回|行为|持有|预览|输出|等于|来自|命令|开关|授予|环境|模型|会话|地址|账户|账户|表格|\b(?:do not|don.t|not|can.t|keep|should|renders?|apply|provide[sd]?|injects?|includes?|through|via|from|takes?|links?|per|before|after|click|filter|route|restrict|obtain|send|host|snapshot|boolean|strings?|secrets?|events?|trigger|provider|request|token|files?|environments?|example|previous|new|payload|sets?|opens?|select|press)\b|`[A-Za-z_][\w:/.@-]{2,}`|#[\dA-Fa-f]{6}\b|\b\d+(?:\.\d+)?(?:px|kib|mib|ms|%)\b", s, re.I):
            return "enforceable", "observable-candidate", "A test or static check could distinguish the stated value, ownership, ordering or externally visible behavior."
        if re.search(r"体验|重点|合适|偏向|可读|可理解|自然|清晰|考虑|必要|谨慎|价值|感觉|定位|愿意|要让|希望|应避免|太.{1,3}了|是否值得|\b(?:clarity|easier|intuitive|useful|appropriate|consider|ideal|better|typically|readab|simple|user-friendly|helpful)\b", s, re.I):
            return "judgment", "candidate", "Usability, relevance or deliberation needs human or product-specific evaluation."
        if kind == 'table-row' and (s.count('|') >= 3 and any(c in s for c in ('`', '→', '：', ':'))):
            return "enforceable", "table-candidate", "This row associates named inputs, states or values. Verify the mapping against its owner."
        if re.search(r"(?:\]\(phaneris://|^\s*(?:see|参见|参照|见)\s*\[|^\s*(?:[-*]\s*)?(?:[a-z]\d+|证据)\s*[：:]\s*\[)", s, re.I):
            return "not-a-claim", "locator", "In-product navigation or a pointer to an external primary source."
        if re.search(r"用户说|举例|例如有位|假设你|示意|真实原话|教训|采集时间|原[始版]记录|\b(?:Imported:|Last updated|historically|at the time|imagine|hypothetical|for illustration)\b", s, re.I):
            return "outside-taxonomy", "illustrative-or-historical", "A scenario, quotation or historical record. Preserve the distinction from a required product behavior."
        if re.search(r"思路|自主|尽量|澄清|合乎|减少.{0,6}负担|更好|更.{0,4}(?:容易|直观|简单)|方案取向|必要性|有助于|统一.{0,6}口径|选择|避免|原则|倾向|理念|目标|愿|\b(?:principle|reasoning|practical|careful|ideally|suitable|recogniz|decid|advice|best practice|brittle|more sense|noteworthy|help|explains?|why)\b", s, re.I):
            return "judgment", "candidate", "A qualitative rationale, design preference or choice about the user's intent."
        if kind == 'table-row' or re.search(r"[\d.]+\s*(?:%|px|pt|rem|KB|MB|GB|MiB|KiB|秒|分钟|条|个|轮)|v?\d+\.\d+\.\d+|不.{0,10}(?:前|条件|依据|改变|代表)|当前|此时|本地|可从|补全|顺序|效果|上下文|导向|派发|成本|评估|预算|结果|记录|授权|工作|来源|分组|排序|筛选|引用|章节|阶段|交付|落在|停止|查找|重新|已有|绘制|表面|采用|产品|后端|客户端|是否|可重新|继承|描述|持续|每个|分类|规划|功能|事后|边界|合成|取消|\b(?:manage|stop|reset|find|search|close|set|gets?|deliver|receives?|connect(?:ion|s)?|endpoints?|cli|tools?|client|desktop|service|export|install|opened|examples?|notes?|input|output|built|data|state|assets?|errors?|install|action|schedule|labels?|color|gradient|form|click|users?|preferences?|more than|less than|equals?|result|options?|changes?|writable|enabled|rebuildable|depends?|matches?|several|both|one|two|three|available|disabled)\b", s, re.I):
            return "enforceable", "observable-candidate", "A concrete condition, mapping, quantity, source or action can be compared with a reference fixture."
        if re.search(r"^\s*(?:\(\d+\)\s*|[-*]\s*)?(?:\*\*)?(?:add|create|open|pin|tap|drag|put|run|try|remove|modify|enable|disable|go|edit|write|list|view|save|show|load|refresh|copy|type|enter|select|press|rename|insert|append|pass|send|choose|turn|switch|check|record|keep|move|pick|make|provide|place|follow|use|prevent)\b", s, re.I) or re.search(r"(?:^commands$|validation|cron matching|自检|操作方式|settings|color conventions|add an icon)", heading, re.I):
            return "enforceable", "procedure-candidate", "A documented operation has a reproducible entry point or output to check."
        if re.fullmatch(r".{2,65}[：:]", s) or re.search(r"^\s*[-*]?\s*[^。.!?]{0,42}\[[^]]+\]\(https?://[^)]+\)[.。]?$", s):
            return "not-a-claim", "locator", "Lead-in, label or external source locator."
        return "unresolved", "unverified", "No verified implementation or test; a historical observation or unsupported assertion cannot safely be treated as a judgment call."

    counts = collections.Counter()
    fields = ["path", "start", "end", "section", "kind", "classification", "evidence_status", "source_candidates", "basis", "text"]
    with (ROOT / 'analysis/agent-context-audit/reviewed-claims.tsv').open(encoding='utf-8') as stream:
        reviewed = {r['claim_sha256']: r for r in csv.DictReader(stream, delimiter='\t')}
    seen_reviews = set()
    reviewed_text = {}
    review_basis = {
        'enforceable': 'Individually reviewed. The stated behavior, configuration or operation can be exercised; a passing regression is a separate requirement.',
        'judgment': 'Individually reviewed. This is a preference, design decision, interpretation or choice about user intent.',
        'outside-taxonomy': 'Individually reviewed historical observation, attribution, quotation, scenario or external/legal fact.',
        'not-a-claim': 'Individually reviewed label, markup, source locator or incomplete framing fragment.',
        'restates': 'Checked against the named code or manifest at the pinned revision.',
    }
    type_rows = collections.defaultdict(list)
    type_file = LEDGER / "skill-imports.jsonl"
    if type_file.is_file():
        for line in type_file.read_bytes().splitlines():
            fact = json.loads(line)
            type_rows[fact['path']].append(fact)
    with (LEDGER / "claims.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        out = csv.writer(stream)
        out.writerow(fields)
        for p, txt in blobs([e for e in entries if document(e[0])]):
            for first, end, heading, kind, s in spans(txt):
                refs = references(s)
                category, status, basis = classify(p, first, heading, kind, s, refs)
                typed = [r for r in type_rows.get(p, ()) if first <= r['line'] <= end]
                if typed:
                    errors = sum('diagnostic' in r for r in typed)
                    category, status = ('enforceable', 'local-ts-diagnostic') if errors else ('restates', 'local-ts-match')
                    basis = f"skill-imports.jsonl tests {len(typed)} named imports/size literals at this location. {errors} compiler diagnostics. This evidence covers those facts only."
                key = hashlib.sha256('\0'.join([p, str(first), s]).encode()).hexdigest()
                if key in reviewed:
                    review = reviewed[key]
                    category = review['classification']
                    status = 'checked-source' if review['source'] else 'individual-triage'
                    refs = sorted(set(refs) | {f for f in review['source'].split('; ') if f})
                    basis = review_basis[category]
                    seen_reviews.add(key)
                    reviewed_text[p,s] = category, status, basis, refs
                out.writerow([p, first, end, heading, kind, category, status, " | ".join(refs), basis, s])
                counts[p] += 1
    if seen_reviews != reviewed.keys():
        raise ValueError('Frozen claim annotations do not match the corpus')
    with (LEDGER / "files.csv").open("w", encoding="utf-8-sig", newline="") as stream, (LEDGER / "docs-rules-skills.csv").open("w", encoding="utf-8-sig", newline="") as scoped:
        out = csv.writer(stream)
        subset = csv.writer(scoped)
        header = ["path", "git_blob_bytes", "git_blob_oid", "audience", "claim_spans", "baseline"]
        out.writerow(header)
        subset.writerow(header)
        for p, oid, size in entries:
            row = [p, size, oid, audience(p), counts[p], BASE]
            out.writerow(row)
            if document(p) or audience(p) in ('executable-rule-or-rule-test', 'runtime-prompt-source'):
                subset.writerow(row)
    with (LEDGER / "working-tree.csv").open("w", encoding="utf-8-sig", newline="") as stream, (LEDGER / "working-claims.csv").open("w", encoding="utf-8-sig", newline="") as claims:
        out = csv.writer(stream)
        out.writerow(["path", "working_bytes", "source", "audience"])
        working = csv.writer(claims)
        working.writerow(fields)
        dirty = git(ROOT, "diff", "--name-only", "-z", BASE).decode().split("\0")
        other = git(ROOT, "ls-files", "--others", "--exclude-standard", "-z").decode().split("\0")
        for p in sorted(set(dirty + other) - {""}):
            if p.startswith(("analysis/agent-context-audit/", "scripts/verification/agent-context/")):
                continue
            f = ROOT / p
            if f.is_file() and (document(p) or p.startswith("docs/")):
                out.writerow([p, f.stat().st_size, "modified" if p in paths else "untracked", audience(p)])
                if document(p):
                    for first, end, heading, kind, s in spans(f.read_text(encoding='utf-8-sig')):
                        refs = references(s)
                        category, status, basis = classify(p, first, heading, kind, s, refs)
                        if (p,s) in reviewed_text:
                            category, status, basis, refs = reviewed_text[p,s]
                        working.writerow([p, first, end, heading, kind, category, status, ' | '.join(refs), basis, s])
    print(json.dumps({"tracked_files": len(entries), "text_documents": sum(document(p) for p in paths),
        "text_document_bytes": sum(n for p, _, n in entries if document(p)), "spans": sum(counts.values())}))


if __name__ == "__main__":
    main()
