import { settingsEscape } from '@/components/settings/settings-escape'
import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Clock, Globe, MapPin, Pencil } from '@phaneris/ui/icons'
import { LANGUAGES, type LanguageCode } from '@phaneris/shared/i18n'
import { Button } from '@phaneris/ui'
import { getInitials, type PreferencesFormState } from '@/lib/personal-profile'
import { TimezonePicker, clock } from './TimezonePicker'

export type ProfileDraft = Partial<Omit<PreferencesFormState, 'notes'>>

// Circular mean of saturated pixels. The image never leaves the profile.
function applyPortraitColor(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 24
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.drawImage(image, 0, 0, 24, 24)
  const px = ctx.getImageData(0, 0, 24, 24).data
  let x = 0,
    y = 0
  for (let n = 0; n < px.length; n += 4) {
    const r = px[n] / 255,
      g = px[n + 1] / 255,
      b = px[n + 2] / 255
    const high = Math.max(r, g, b),
      low = Math.min(r, g, b),
      c = high - low
    if (px[n + 3] < 190 || c < 0.12 || high < 0.2 || low > 0.8) continue
    const angle = ((high === r ? (g - b) / c : high === g ? 2 + (b - r) / c : 4 + (r - g) / c) * Math.PI) / 3
    x += Math.cos(angle) * c
    y += Math.sin(angle) * c
  }
  if (Math.hypot(x, y) <= 15) return
  const hue = Math.round((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
  const host = image.closest<HTMLElement>('.profile-page')
  host?.style.setProperty('--profile-light', `hsl(${hue} 61% ${hue > 40 && hue < 175 ? 34 : 45}%)`)
  host?.style.setProperty('--profile-dark', `hsl(${hue} 87% 70%)`)
}

function LocalTime({ zone }: { zone: string }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(timer)
  }, [])
  return (
    <li>
      <Clock />
      <time>{clock(zone, now)?.split(' ')[0]}</time>
      {zone}
    </li>
  )
}

export function ProfileCover({
  profile,
  editing,
  change,
  finish,
  start,
}: {
  profile: PreferencesFormState
  editing: boolean
  change: (patch: ProfileDraft) => void
  finish: (save: boolean) => void
  start: () => void
}) {
  const { t, i18n } = useTranslation()
  const [imageError, setImageError] = useState(false)
  const [broken, setBroken] = useState('')
  const [choosing, setChoosing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const locale = (i18n.resolvedLanguage ?? i18n.language) as LanguageCode
  const name = profile.name.trim() || t('settings.preferences.defaultName')
  const initials = getInitials(name)
  const location = [profile.city, profile.region, profile.country].filter(Boolean).join(', ')
  const url = profile.avatarDataUrl
  const image = url !== broken && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url) ? url : ''
  const banner = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = banner.current?.closest<HTMLElement>('.profile-page')
    const photo = banner.current?.querySelector<HTMLImageElement>('.portrait img')
    if (photo?.complete && photo.naturalWidth) applyPortraitColor(photo)
    return () => {
      host?.style.removeProperty('--profile-light')
      host?.style.removeProperty('--profile-dark')
    }
  }, [image])

  const chooseAvatar = async () => {
    setChoosing(true)
    try {
      const [path] = await window.electronAPI.openFileDialog()
      if (!path) return
      const dataUrl = await window.electronAPI.readFilePreviewDataUrl(path, 768)
      if (!dataUrl.startsWith('data:image/png;base64,')) throw new Error('Unsupported image')
      setImageError(false)
      setBroken('')
      change({ avatarDataUrl: dataUrl })
    } catch {
      setImageError(true)
    } finally {
      setChoosing(false)
    }
  }
  const field = (key: 'name' | 'bio' | 'city' | 'region' | 'country', label: string) => (
    <label className="labeled">
      <span>{label}</span>
      <input
        className="craft-field-surface craft-control"
        value={profile[key]}
        autoComplete="off"
        maxLength={key === 'bio' ? 100 : 64}
        onChange={(e) => change({ [key]: e.target.value })}
      />
    </label>
  )
  const close = (save: boolean) => {
    setImageError(false)
    finish(save)
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }))
  }
  return (
    <div className={editing ? 'identity editing' : 'identity'}>
      <header className="person">
        <div className="hero-art" aria-hidden="true" ref={banner}>
          {image ? (
            <>
              <img className="ambience" src={image} alt="" />
              <div className="portrait">
                <img
                  src={image}
                  alt=""
                  onLoad={(e) => applyPortraitColor(e.currentTarget)}
                  onError={() => setBroken(image)}
                />
              </div>
            </>
          ) : (
            <span className="initials">{initials}</span>
          )}
        </div>
        <div className="person-body">
          <div className="byline">
            <h1>{name}</h1>
            {profile.bio && <p>{profile.bio}</p>}
          </div>
          <ul className="metadata">
            {location && (
              <li>
                <MapPin />
                {location}
              </li>
            )}
            {profile.timezone && <LocalTime zone={profile.timezone} />}
            <li data-setting="settings.profile.language">
              <Globe />
              {LANGUAGES[locale]?.nativeName ?? locale}
            </li>
          </ul>
          {!editing && (
            <button type="button" ref={editButton} className="craft-control open-person" onClick={start}>
              <Pencil />
              {t('settings.profile.edit')}
            </button>
          )}
        </div>
      </header>
      {editing && (
        <form
          className="personal-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!choosing) close(true)
          }}
          {...settingsEscape(() => {
            if (!choosing) close(false)
          })}
        >
          <div className="form-line">
            <h2>{t('settings.profile.edit')}</h2>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" disabled={choosing} onClick={() => close(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={choosing}>
                <Check className="size-4" />
                {t('common.save')}
              </Button>
            </div>
          </div>
          <div className="twocol">
            {field('name', t('settings.preferences.name'))}
            {field('bio', t('settings.profile.bio'))}
          </div>
          <div className="trio" data-setting="settings.preferences.location">
            {field('city', t('settings.preferences.city'))}
            {field('region', t('settings.preferences.region'))}
            {field('country', t('settings.preferences.country'))}
          </div>
          <div className="inline-meta">
            {t('settings.preferences.timezone')}
            <TimezonePicker value={profile.timezone} onChange={(timezone) => change({ timezone })} />
          </div>
          <div className="inline-meta" data-setting="settings.profile.avatar">
            <div className="avatar-label">
              <div className="tiny-portrait">{image ? <img alt="" src={image} /> : initials}</div>
              <span>
                {t('settings.profile.avatar')}
                <small>{t('settings.preferences.avatarStorage')}</small>
              </span>
            </div>
            <div className="flex gap-2">
              {url && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={choosing}
                  onClick={() => {
                    setImageError(false)
                    change({ avatarDataUrl: '' })
                  }}
                >
                  {t('common.remove')}
                </Button>
              )}
              <Button type="button" variant="outline" disabled={choosing} onClick={chooseAvatar}>
                {t('settings.profile.choose')}
              </Button>
            </div>
          </div>
          {(imageError || (url && !image)) && (
            <p role="alert" className="text-destructive-text">
              {t('settings.profile.imageError')}
            </p>
          )}
        </form>
      )}
    </div>
  )
}
