const DURATION_PREFERENCE_KEY = 'craft.trajectory.duration'
const VIEW_PREFERENCE_KEY = 'craft.trajectory.view'
export const RUN_VIEWS = ['overview', 'trajectory', 'decisions', 'context', 'map'] as const

export type TrajectoryRunView = typeof RUN_VIEWS[number]

export function readDurationPreference(): boolean {
  try {
    return localStorage.getItem(DURATION_PREFERENCE_KEY) === '1'
  } catch {
    return false
  }
}

export function readViewPreference(): TrajectoryRunView {
  try {
    const value = localStorage.getItem(VIEW_PREFERENCE_KEY)
    if (value === 'prompt') return 'context'
    if (value === 'timeline' || value === 'events') return 'trajectory'
    if (value === 'overview' || value === 'trajectory' || value === 'decisions' || value === 'context' || value === 'map') return value
  } catch {
    // Best-effort preference only.
  }
  return 'overview'
}

export function saveViewPreference(view: TrajectoryRunView) {
  try {
    localStorage.setItem(VIEW_PREFERENCE_KEY, view)
  } catch {
    // Best-effort preference only.
  }
}

export function saveDurationPreference(next: boolean) {
  try {
    localStorage.setItem(DURATION_PREFERENCE_KEY, next ? '1' : '0')
  } catch {
    // storage may be unavailable (private mode) — preference is best-effort
  }
}
