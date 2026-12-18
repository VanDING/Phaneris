import { setTimeout as sleep } from 'node:timers/promises'

/** Nothing has been dispatched while waiting. Never keep a click queued after revocation. */
export async function waitForInputGap(
  ready: () => Promise<boolean>,
  live: () => boolean,
  waiting: (value: boolean) => void,
  now = () => performance.now(),
  delay: (ms: number) => Promise<void> = sleep,
) {
  const deadline = now() + 3000
  let shown = false
  try {
    while (live() && now() < deadline) {
      const quiet = await ready()
      if (!live() || now() >= deadline) return false
      if (quiet) return true
      if (!shown) waiting((shown = true))
      await delay(Math.min(125, deadline - now()))
    }
    return false
  } finally {
    if (shown) waiting(false)
  }
}
