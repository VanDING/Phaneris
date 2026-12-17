import { type MessageReference, type StoredMessage } from '@phaneris/core/types'
import { readableUserText, userMessageView } from '@phaneris/core/utils'

/**
 * Only a view of selections crosses the sharing boundary. Local handles preserve
 * grouping and thumbnail associations within the viewer, without granting a target.
 * Never modify the stored session, which is still required for retry and recovery.
 */
export function viewerMessage(message: StoredMessage): StoredMessage {
  if (message.type !== 'user') return message
  const view = userMessageView(message)
  if (!view.groups.length && !message.badges?.length && !view.plan && view.body === message.content) return message

  const handles = new Map<string, string>()
  const images = new Map<number, string>()
  const items: MessageReference[] = []
  for (const group of view.groups) {
    const handle = handles.get(group.key) ?? 'shared:' + (handles.size + 1)
    handles.set(group.key, handle)
    for (const item of group.items) {
      const common = { id: String(items.length + 1), quote: item.quote, note: item.note }
      if (item.kind === 'message') {
        items.push({ ...common, kind: 'message', role: item.role, messageId: handle })
      } else {
        const { title, location } = item.source
        const { attachmentIndex } = item
        if (attachmentIndex !== undefined) images.set(attachmentIndex, title)
        items.push({ ...common, kind: 'file', source: { title, location, path: handle }, attachmentIndex })
      }
    }
  }
  return {
    ...message,
    content: readableUserText({ ...view, groups: [] }),
    references: items.length ? { version: 1, items } : undefined,
    badges: undefined,
    attachments: message.attachments?.map((file, index) => {
      const name = images.get(index)
      if (!name) return file
      const id = 'shared:' + message.id + ':' + index
      return { id, storedPath: id, name, type: file.type, size: file.size, mimeType: file.mimeType,
        thumbnailBase64: file.thumbnailBase64 }
    }),
  }
}
