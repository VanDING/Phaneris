import { atom } from 'jotai'
import type { SettingsSubpage } from '../../../shared/types'

/** One navigation request, including when the destination page is already selected. */
export const settingsTargetAtom = atom<{ page: SettingsSubpage; key: string; section?: SettingsSubpage; label: string } | null>(null)
