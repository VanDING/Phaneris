import { getCredentialManager, type CredentialId, type StoredCredential } from '@phaneris/shared/credentials'

type CredentialWrite = { id: CredentialId; value: StoredCredential }

/** The vault and config are separate stores. Stage credentials, then publish the
 * connection and its default together. Restore the previous vault values if
 * the configuration commit or any credential write fails. */
export async function commitConnectionSetup(
  credentials: readonly CredentialWrite[],
  commit: () => boolean,
): Promise<void> {
  const manager = getCredentialManager()
  const writes = await Promise.all(credentials.map(async item => ({
    ...item, previous: await manager.get(item.id, { throwOnError: true }),
  })))
  let attempted = 0
  try {
    for (const { id, value } of writes) {
      attempted += 1
      await manager.set(id, value)
    }
    if (!commit()) throw new Error('Connection changed during setup. Refresh the connection list and try again.')
  } catch (error) {
    const rollback = await Promise.allSettled(writes.slice(0, attempted).map(({ id, previous }) =>
      previous ? manager.set(id, previous) : manager.delete(id, { throwOnError: true })))
    if (rollback.some(result => result.status === 'rejected')) {
      throw new Error('Connection setup failed and its saved credential could not be restored.', { cause: error })
    }
    throw error
  }
}
