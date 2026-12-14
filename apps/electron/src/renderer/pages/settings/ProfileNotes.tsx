import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { List, ShieldCheck } from '@phaneris/ui/icons'
import { Button } from '@phaneris/ui'
import { preferencePromptFields } from '@phaneris/shared/config/preferences-prompt'
import type { LanguageCode } from '@phaneris/shared/i18n'
import { SettingsSegmentedControl } from '@/components/settings'
import type { PreferencesFormState } from '@/lib/personal-profile'

type Mode = 'read' | 'edit' | 'shared'

// Plain React text only. Reading a preference must never fetch embedded URLs or execute HTML.
function inline(text: string) {
  return text
    .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)
    .map((part, i) =>
      i % 2 === 0 ? (
        part
      ) : part.startsWith('**') ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        <code key={i}>{part.slice(1, -1)}</code>
      )
    )
}

function readNotes(value: string) {
  const headings: string[] = []
  const body: ReactNode[] = []
  let items: ReactNode[] = []
  const flush = () => {
    if (items.length) body.push(<ul key={body.length}>{items}</ul>)
    items = []
  }
  for (const line of value.split(/\r?\n/)) {
    const item = line.match(/^\s*[-*+] (.+)$/)
    if (item) {
      items.push(<li key={items.length}>{inline(item[1])}</li>)
      continue
    }
    flush()
    const heading = line.match(/^#{1,6} +(.+)$/)
    if (heading) {
      headings.push(heading[1])
      body.push(
        <h3 key={body.length} tabIndex={-1}>
          {inline(heading[1])}
        </h3>
      )
    } else if (line.trim()) body.push(<p key={body.length}>{inline(line)}</p>)
  }
  flush()
  return { headings, body }
}

function SharedFields({ profile }: { profile: PreferencesFormState }) {
  const { t, i18n } = useTranslation()
  const { name, timezone, city, region, country, notes } = profile
  const fields = preferencePromptFields(
    {
      name,
      timezone,
      location: city || region || country ? { city, region, country } : undefined,
      notes,
    },
    (i18n.resolvedLanguage ?? i18n.language) as LanguageCode
  )
  if (!fields) return <p className="py-6 text-text-secondary">{t('settings.profile.unset')}</p>
  const rows = [
    [t('settings.preferences.name'), fields.name],
    [t('settings.preferences.location'), fields.location],
    [t('settings.preferences.timezone'), fields.timezone],
    [t('settings.profile.language'), fields.language],
    [t('settings.profile.notes'), fields.notes],
  ]
  return (
    <div className="shared">
      <h3>
        <ShieldCheck className="size-4 shrink-0" />
        {t('settings.profile.privacy')}
      </h3>
      <dl>
        {rows.map(
          ([label, value]) =>
            value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            )
        )}
      </dl>
    </div>
  )
}

export function ProfileNotes({
  profile,
  update,
  status,
}: {
  profile: PreferencesFormState
  update: (notes: string) => void
  status: ReactNode
}) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<Mode>('read')
  const [outline, setOutline] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const selection = useRef([0, 0])
  const notes = mode === 'read' ? profile.notes : ''
  const { headings, body: blocks } = useMemo(() => readNotes(notes), [notes])
  function switchMode(next: Mode) {
    if (mode === next) return
    setOutline(false)
    setMode(next)
    if (editor.current) selection.current = [editor.current.selectionStart, editor.current.selectionEnd]
    requestAnimationFrame(() => {
      const field = editor.current
      if (field) {
        field.focus({ preventScroll: true })
        field.setSelectionRange(selection.current[0], selection.current[1])
      }
    })
  }
  return (
    <section className="doc">
      <div className="doc-head">
        <div className="docbar">
          <div className="doc-title">
            <h2>{t('settings.profile.notes')}</h2>
            {headings.length > 1 && (
              <button
                type="button"
                aria-expanded={outline}
                className="craft-control square"
                aria-label={t('settings.profile.index')}
                onClick={() => setOutline(!outline)}
              >
                <List className="size-4" />
              </button>
            )}
          </div>
          <SettingsSegmentedControl<Mode>
            aria-label={t('settings.profile.notes')}
            value={mode}
            onValueChange={switchMode}
            options={[
              { value: 'read', label: t('settings.profile.read') },
              { value: 'edit', label: t('common.edit') },
              { value: 'shared', label: t('settings.profile.preview') },
            ]}
          />
        </div>
        {outline && (
          <div className="doc-index">
            {headings.map((text, i) => (
              <button
                type="button"
                className="craft-control"
                key={i}
                onClick={() => {
                  const section = body.current?.querySelectorAll('h3')[i]
                  setOutline(false)
                  requestAnimationFrame(() => {
                    section?.focus({ preventScroll: true })
                    section?.scrollIntoView({ block: 'start' })
                  })
                }}
              >
                {inline(text)}
              </button>
            ))}
          </div>
        )}
      </div>
      {mode === 'read' && (
        <div ref={body} className="reading">
          {blocks.length ? (
            blocks
          ) : (
            <div className="blank">
              <Button variant="outline" onClick={() => switchMode('edit')}>
                {t('common.edit')} {t('settings.profile.notes')}
              </Button>
            </div>
          )}
        </div>
      )}
      {mode === 'edit' && (
        <>
          <textarea
            ref={editor}
            className="notebook craft-field-surface craft-control"
            aria-label={t('settings.profile.notes')}
            placeholder={t('settings.preferences.notesPlaceholder')}
            value={profile.notes}
            onChange={(e) => update(e.target.value)}
          />
          <div className="editor-foot">
            {status}
            <span>{t('settings.profile.characters', { length: Array.from(profile.notes).length })}</span>
          </div>
        </>
      )}
      {mode === 'shared' && <SharedFields profile={profile} />}
    </section>
  )
}
