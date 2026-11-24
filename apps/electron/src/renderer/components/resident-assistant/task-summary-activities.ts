import type { Message } from '@phaneris/core/types'

export function summarizeActivities(messages: readonly Message[], inputId?: string, delegated = false, resultId?: string) {
  const start = messages.findIndex(message => message.id === inputId || message.backendMessageId === inputId && !!inputId)
  const result = resultId ? messages.findIndex(message => message.id === resultId) : -1
  const todos: { content: string; status: 'pending' | 'in_progress' | 'completed' | 'interrupted' }[] = []
  const skills = new Set<string>()
  const files = new Set<string>()
  const sources = new Set<string>()
  const turnIds = new Set<string>()
  let progress: string | undefined
  for (let i = start < 0 ? result : start; i >= 0 && i < messages.length; i++) {
    const message = messages[i]!
    if (i > start && start >= 0 && message.role === 'user' && !message.hidden && !message.isQueued) break
    if (message.hidden) continue
    if (message.turnId) turnIds.add(message.turnId)
    if (message.isIntermediate && message.turnId?.includes('__progress')) progress = message.content
    if (message.role === 'tool' && message.toolStatus === 'completed' && !message.isError) {
      const name = message.toolName?.toLowerCase()
      const input = message.toolInput
      if (name === 'todowrite' && Array.isArray(input?.todos)) {
        todos.length = 0
        for (const item of input.todos) {
          if (typeof item?.content === 'string' && ['pending', 'in_progress', 'completed', 'interrupted'].includes(item.status)) {
            todos.push({ content: item.content, status: item.status })
          }
        }
      }
      if (name === 'read') {
        const path = input?.file_path ?? input?.path
        if (typeof path === 'string') {
          const skill = path.match(/(?:^|[/\\])skills[/\\]([^/\\]+)[/\\]SKILL\.md$/i)?.[1]
          if (skill) skills.add(skill)
          else if (/^(?:[A-Za-z]:[/\\]|[/\\])/.test(path)) files.add(path)
        }
      }
      if (typeof input?.sourceSlug === 'string' && /(?:^|__)source_(read_resource|get_prompt)$/.test(name ?? '')) {
        sources.add(input.sourceSlug)
      } else if (name?.startsWith('mcp__') && message.toolDisplayMeta?.category === 'source') {
        sources.add(message.toolDisplayMeta.displayName)
      }
    }
    if (i === result || !delegated && message.role === 'assistant' && !message.isIntermediate) break
  }
  return { todos, skills: [...skills], files: [...files], sources: [...sources], progress, turnIds }
}
