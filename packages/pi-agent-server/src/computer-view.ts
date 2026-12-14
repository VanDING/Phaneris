import type { TranscriptContext } from '@earendil-works/pi-ai'
import type { ComputerView } from '@phaneris/shared/agent/computer-use'
import { isDesktopTool } from '@phaneris/shared/agent/backend/pi/constants'
import { redactBrowserToolArguments } from '@phaneris/shared/utils/browser-input-privacy'

// SDK messages stay live across turns. An executed form value or search query
// must not reappear in the next model, handoff, compaction or cache-warm request.
export function omitWindowInputs(context: TranscriptContext): TranscriptContext {
  let changed = false
  const messages = context.messages.map((message) => {
    if (message.role !== 'assistant' || !message.content.some((c) => c.type === 'toolCall' && isDesktopTool(c.name)))
      return message
    changed = true
    return {
      ...message,
      content: message.content.map((c) =>
        c.type === 'toolCall' && isDesktopTool(c.name)
          ? { ...c, arguments: redactBrowserToolArguments(c.name, c.arguments) as typeof c.arguments }
          : c,
      ),
    }
  })
  return changed ? { ...context, messages } : context
}

/** Only the provider request copy can borrow the latest observation. Never
 * mutate AgentSession messages, SDK journals, compaction or canonical state. */
export class ComputerViews {
  private staged = new Map<string, ComputerView>()
  private current?: { run: string; call: string; view: ComputerView }
  stage(call: string, view: ComputerView) {
    this.staged.set(call, view)
  }
  commit(run: string, call: string) {
    const view = this.staged.get(call)
    this.clear()
    if (view) this.current = { run, call, view }
  }
  clear() {
    this.staged.clear()
    this.current = undefined
  }
  project(context: TranscriptContext, run: string | undefined, images: boolean): TranscriptContext {
    const record = this.current
    if (!record || record.run !== run) return context
    const { view, call } = record
    const messages = context.messages.slice()
    let i = messages.length
    while (i--) {
      const m = messages[i]
      if (m.role === 'toolResult' && m.toolCallId === call && isDesktopTool(m.toolName)) break
    }
    const result = messages[i]
    if (!result || result.role !== 'toolResult') return context
    messages[i] = {
      ...result,
      content: [
        ...result.content,
        { type: 'text', text: view.text },
        ...(images && view.image ? [{ type: 'image' as const, ...view.image }] : []),
      ],
    }
    return { ...context, messages }
  }
}
