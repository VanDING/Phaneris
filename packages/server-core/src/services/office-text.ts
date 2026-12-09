import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

type OfficeResult = { markdown: string } | { error: string }

export async function extractOfficeMarkdown(path: string, callerSignal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(20_000)
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout
  signal.throwIfAborted()
  const bundledEntry = join(__dirname, 'office-text-worker.cjs')
  const entry = existsSync(bundledEntry) ? bundledEntry : join(__dirname, 'office-text-worker.ts')
  const worker = new Worker(entry, {
    workerData: path,
    resourceLimits: { maxOldGenerationSizeMb: 384 },
  })
  let cancel: () => void
  try {
    return await new Promise<string>((resolve, reject) => {
      cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel, { once: true })
      worker.once('message', (result: OfficeResult) => {
        if ('error' in result) reject(new Error(result.error))
        else resolve(result.markdown)
      })
      worker.once('error', reject)
      worker.once('exit', code => reject(new Error('Office text worker exited without a result (' + code + ')')))
    })
  } finally {
    signal.removeEventListener('abort', cancel!)
    await worker.terminate()
  }
}
