import type { Message } from '@phaneris/core/types'

/** The last attempt for each task in this turn owns its user-visible dispatch outcome. */
export function rejectedDispatches(messages: readonly Message[], inputId: string) {
  const start = messages.findLastIndex(message => message.id === inputId)
  const attempts = new Map<string, Message>()
  if (start < 0) return []
  for (const message of messages.slice(start + 1)) {
    if (message.role !== 'tool' || message.hidden || message.parentToolUseId) continue
    const name = message.toolName?.replace(/^mcp__session__/, '')
    if (name === 'assistant_coordinate' && (message.toolInput?.command as {action?:string})?.action === 'intake') {
      attempts.set('intake', message)
    } else if (name === 'assistant_configure' && message.toolInput?.id === 'automations.run') {
      attempts.set('automation:' + JSON.stringify(message.toolInput.value), message)
    }
  }
  return [...attempts.values()].filter(message => message.isError).map(message => {
    const raw = message.toolResult ?? ''
    const title = String(message.toolInput?.title ?? '任务').slice(0, 180)
    let detail: string
    if (message.toolInput?.id === 'automations.run') detail = '自动化手动触发未成功。' + raw.slice(0, 700)
    else if (raw.includes('no_acceptance_criterion')) detail = '未派发，Worker 未启动。请在原任务上补齐任务级验收条件后重试。'
    else if (raw.includes('context_task_scope_conflict')) detail = '未派发，Worker 未启动。本次派工超出了当前已选材料范围。'
    else if (raw.includes('is not ready:')) detail = '未派发，Worker 未启动。就绪检查未通过。' + raw.slice(0, 500)
    else detail = '派工工具返回错误，尚未确认本次派发成功。' + raw.slice(0, 500)
    return { id: 'dispatch-feedback:' + message.id, content: title + '：' + detail }
  })
}
