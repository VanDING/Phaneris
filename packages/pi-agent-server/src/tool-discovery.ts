import { Type } from 'typebox';
import type { ExtensionAPI, ToolDefinition } from '@earendil-works/pi-coding-agent';

type Catalog = Pick<ExtensionAPI, 'getAllTools' | 'getActiveTools' | 'setActiveTools'>;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
const aliases: Record<string, string> = {
  assistant_coordinate: '委托 办理 创建任务 跟进 交付 验收 修改',
  task_query: '查询 任务 进度 状态 工作',
  assistant_capabilities: '产品 功能 设置 选项',
  assistant_inspect: '查看 检查 设置 读取配置',
  assistant_configure: '修改 设置 配置 应用',
  project_memory_append: '记住 保存 项目约定 项目笔记',
  source_activate: '激活 连接 数据源',
  source_oauth_trigger: '授权 登录 认证',
  source_credential_prompt: '密钥 凭据 认证',
}
const schema = Type.Object({
  query: Type.String({ description: 'Purpose, exact tool name, namespace, or empty for a directory. Chinese and mixed queries are supported.' }),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
});

/** Word segmentation preserves CJK terms; exact phrases and names receive priority. */
function terms(text: string): string[] {
  return [...new Set([...segmenter.segment(text.normalize('NFKC').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/_/g, ' '))]
    .filter(part => part.isWordLike).map(part => part.segment))];
}

/** Uses the SDK active-set API so loading remains recorded in its canonical transcript. */
export function createPhanerisToolSearch(tools: Catalog, availability: (name: string) => { status: string; reason?: string } | undefined = () => undefined,
  onDiscovered?: (name: string) => void): ToolDefinition<typeof schema> {
  type Document = { parametersJson: string; description: string; namespace: string; text: string; words: Set<string> };
  let documents = new Map<string, Document>();
  return {
    name: 'tool_search', label: 'Find tools', parameters: schema,
    description: 'Find connected tools by purpose, exact name or namespace, including Chinese queries. An empty query lists a directory. Reports already available matches separately from newly loaded tools. Missing connections must be enabled/authenticated before their tools can appear. Loading does not grant permission.',
    exposure: 'model-only', defaultActive: false, reachesTools: () => 'all',
    async execute(_id, { query, limit = 8, offset = 0 }) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('limit must be an integer between 1 and 50');
      if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('offset must be a nonnegative integer');
      const active = tools.getActiveTools();
      const catalog = tools.getAllTools();
      const candidates = catalog.filter(tool => tool.exposure === 'deferred' || tool.exposure === 'codemode' || availability(tool.name)?.status === 'unsupported');
      const normalized = query.normalize('NFKC').toLowerCase().trim();
      const names = normalized ? catalog.filter(tool => tool.exposure !== 'hidden' && tool.name.normalize('NFKC').toLowerCase() === normalized) : [];
      const exact = names.find(tool => tool.name === query.trim()) ?? (names.length === 1 ? names[0] : undefined);
      const queryTerms = exact || !normalized ? [] : terms(query);
      // The SDK returns fresh ToolInfo wrappers around registered definitions.
      // Reuse their searchable fields, but read exposure, order and availability live.
      const nextDocuments = new Map<string, Document>();
      const ranked = exact ? [{ tool: exact }] : candidates.map((tool, index) => {
        if (!normalized) return { tool, score: 1, index };
        const namespace = `${tool.namespace?.name ?? ''} ${tool.namespace?.description ?? ''} ${tool.namespace?.aliases?.join(' ') ?? ''}`;
        // Extensions can edit a registered schema in place between queries.
        const parametersJson = JSON.stringify(tool.parameters);
        let document = documents.get(tool.name);
        if (!document || document.parametersJson !== parametersJson || document.description !== tool.description || document.namespace !== namespace) {
          const text = `${tool.name} ${aliases[tool.name.replace(/^mcp__session__/, '')] ?? ''} ${tool.description} ${parametersJson} ${namespace}`.normalize('NFKC').toLowerCase();
          document = { parametersJson, description: tool.description, namespace, text, words: new Set(terms(text)) };
        }
        nextDocuments.set(tool.name, document);
        const { text, words } = document;
        const score = (tool.name.toLowerCase().endsWith(`__${normalized}`) ? 100 : 0)
          + (tool.namespace?.name.toLowerCase().split(':').at(-1) === normalized || tool.namespace?.aliases?.some(alias => alias.toLowerCase() === normalized) ? 50 : 0)
          + (text.includes(normalized) ? 10 : 0) + queryTerms.filter(term => words.has(term)).length;
        return { tool, score, index };
      }).filter(match => match.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
      if (normalized && !exact) documents = nextDocuments;
      const matches = ranked.slice(offset, offset + limit).map(({ tool }) => {
        const state = availability(tool.name) ?? { status: 'ready' };
        return {
          name: tool.name,
          description: tool.description.split(/\r?\n/)[0], namespace: tool.namespace?.name,
          parameters: normalized ? tool.parameters : undefined,
          // Host-owned workflows are projected once in the next system section.
          instructions: normalized && !(onDiscovered && tool.name.startsWith('mcp__session__'))
            ? tool.namespace?.instructions : undefined,
          availability: state,
          status: state.status !== 'ready' ? state.status : active.includes(tool.name) ? 'already_available' : 'loaded_now',
        };
      });
      // A directory is observational; it does not activate every listed tool.
      const loaded = normalized ? matches.filter(match => match.status === 'loaded_now' && candidates.some(tool => tool.name === match.name)).map(match => match.name) : [];
      if (loaded.length) tools.setActiveTools([...active, ...loaded]);
      if (normalized) for (const match of matches) {
        if (match.availability.status === 'ready') onDiscovered?.(match.name);
      }
      const directory = !normalized;
      return {
        content: [{ type: 'text', text: matches.length ? JSON.stringify({ directory, totalMatches: ranked.length, offset, hasMore: offset + matches.length < ranked.length,
          nextOffset: offset + matches.length < ranked.length ? offset + matches.length : null,
          matches: matches.map(match => ({ ...match, status: directory && match.status === 'loaded_now' ? 'available_to_load' : match.status })) })
          : 'No matching connected tools. Try another purpose or namespace; verify the required source is connected and enabled.' }],
        details: { loaded, matches, totalMatches: ranked.length, directory, offset, hasMore: offset + matches.length < ranked.length },
      };
    },
  };
}
