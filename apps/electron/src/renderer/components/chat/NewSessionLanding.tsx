import * as React from 'react'
import { useAtomValue } from 'jotai'
import { useTranslation } from 'react-i18next'

import { personalProfileAtom } from '@/atoms/personal-profile'
import { PhanerisSymbol } from '@/components/icons/PhanerisSymbol'
import type { RichTextInputHandle } from '@/components/ui/rich-text-input'
import { getGreetingNameParts, getNewSessionGreeting } from './new-session-greeting'

interface NewSessionLandingProps {
  sessionId: string
  composerRef?: React.RefObject<RichTextInputHandle | null>
}

export const NewSessionLanding = React.memo(function NewSessionLanding({ sessionId, composerRef }: NewSessionLandingProps) {
  const { t, i18n } = useTranslation()
  const { name } = useAtomValue(personalProfileAtom)
  const focusHintId = React.useId()
  const [greetingKey, setGreetingKey] = React.useState<ReturnType<typeof getNewSessionGreeting>>()
  React.useLayoutEffect(() => {
    setGreetingKey(getNewSessionGreeting(sessionId))
  }, [sessionId])
  const line = greetingKey && t(`newSession.greeting.${greetingKey}`, getGreetingNameParts(name, i18n.resolvedLanguage ?? i18n.language))
  const greetingClassName = 'craft-hero-greeting rounded-shape-sm text-center text-display font-normal'

  return (
    <div
      className="pointer-events-none col-start-1 row-start-1 z-component-chrome session-landing hidden select-none flex-col items-center justify-center px-6"
      data-testid="new-session-landing"
    >
      <div className="relative grid w-full place-items-center">
        <PhanerisSymbol tone="outline" className="craft-hero-mark" />
        {line && (composerRef ? (
          <>
            <button
              type="button"
              className={`craft-control pointer-events-auto cursor-pointer ${greetingClassName}`}
              aria-describedby={focusHintId}
              onClick={() => composerRef.current?.focus()}
            >
              <span>{line}</span>
            </button>
            <span id={focusHintId} hidden>{t('newSession.focusComposer')}</span>
          </>
        ) : <p className={greetingClassName}><span>{line}</span></p>)}
      </div>
    </div>
  )
})
