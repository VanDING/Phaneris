import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingsMenuSelect } from '@/components/settings'

export function clock(zone: string, date: Date) {
  if (!zone) return null
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit', minute: '2-digit', timeZone: zone, timeZoneName: 'shortOffset',
    }).format(date).replace('GMT', 'UTC')
  } catch {
    // Preserve unrecognised timezone strings from hand-edited preferences.
    return null
  }
}

export function TimezonePicker({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const { t } = useTranslation()
  const options = useMemo(() => {
    const device = Intl.DateTimeFormat().resolvedOptions().timeZone
    const zones = new Set([device, 'UTC', ...Intl.supportedValuesOf('timeZone')])
    if (value) zones.add(value)
    return [
      { value: '', label: t('settings.profile.unset') },
      ...Array.from(zones, zone => ({ value: zone, label: zone })),
    ]
  }, [value, t])

  return (
    <div className="profile-timezone">
      <SettingsMenuSelect value={value} options={options} onValueChange={onChange}
        searchable ariaLabel={t('settings.preferences.timezone')} />
    </div>
  )
}
