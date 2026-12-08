/** Keep read, download and native filesystem actions in the reader's host adapter. */
const nativeMethods = new Set(['openFile', 'openFileCopy', 'showInFolder', 'openPath', 'showItemInFolder'])
function propertyName(node) {
  if (node.type !== 'MemberExpression') return undefined
  if (node.computed) return node.property.type === 'Literal' ? node.property.value : undefined
  return node.property.name
}

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'Use the reader or its platform adapter for file actions.', recommended: true },
    messages: { noDirectFileOpen: 'Use the file reader for reading and the file-actions adapter for system operations.' },
    schema: [],
  },
  create(context) {
    const file = context.filename.replaceAll('\\', '/')
    if (!file.includes('/renderer/') || file.endsWith('/renderer/platform/file-actions.ts') ||
      file.endsWith('/renderer/platform/client.ts')) return {}
    return {
      MemberExpression(node) {
        if (!nativeMethods.has(propertyName(node))) return
        if (['electronAPI', 'files', 'shell', 'platform'].includes(propertyName(node.object)) ||
          (node.object.type === 'Identifier' && ['electronAPI', 'shell', 'platform'].includes(node.object.name))) {
          context.report({ node, messageId: 'noDirectFileOpen' })
        }
      },
    }
  },
}
