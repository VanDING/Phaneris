type Client = Window['electronAPI']

// Sibling mount effects can share the same read, but a later task (even
// while this RPC is pending) must see a fresh snapshot. Never batch writes,
// explicit invalidations or calls from a different client/workspace.
export function createInitialRead<Api extends object, T>(read: (api: Api, key: string) => Promise<T>) {
  const batches = new WeakMap<Api, Map<string, Promise<T>>>()
  return (api: Api, key: string) => {
    let batch = batches.get(api)
    if (!batch) {
      batch = new Map()
      batches.set(api, batch)
      queueMicrotask(() => batches.delete(api))
    }
    const previous = batch.get(key)
    if (previous) return previous
    const request = read(api, key)
    batch.set(key, request)
    return request
  }
}

export const initialWorkspaceSettings = createInitialRead((api: Client, id) => api.getWorkspaceSettings(id))
const preferences = createInitialRead((api: Client) => api.readPreferences())
export const initialPreferences = () => preferences(window.electronAPI, '')
