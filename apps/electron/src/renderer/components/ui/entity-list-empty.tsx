/**
 * EntityListEmptyScreen — Unified empty state for entity lists.
 *
 * Wraps the Empty primitives into a single configurable component
 * used by SessionList, SourcesListPanel, and SkillsListPanel.
 */

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from './empty'
import { getDocSlug, type DocFeature } from '@phaneris/shared/docs/doc-links'
import { Button } from '@phaneris/ui'
import { openDocs } from '@/atoms/docs'

export interface EntityListEmptyScreenProps {
  icon: React.ReactNode
  title: string
  description: string
  /** Auto-renders a "Learn more" button linking to this doc key */
  docKey?: DocFeature
  prioritizeAction?: boolean
  /** Extra action buttons rendered after "Learn more" */
  children?: React.ReactNode
  className?: string
}

export function EntityListEmptyScreen({
  icon,
  title,
  description,
  docKey,
  prioritizeAction = false,
  children,
  className = 'flex-1',
}: EntityListEmptyScreenProps) {
  const { t } = useTranslation()
  const hasActions = docKey || children

  return (
    <Empty className={className}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {icon}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {hasActions && (
        <EmptyContent>
          {prioritizeAction && children}
          {docKey && (prioritizeAction ? (
            <Button variant="link" onClick={() => openDocs(getDocSlug(docKey))}>{t('common.learnMore')}</Button>
          ) : (
            <button
              onClick={() => openDocs(getDocSlug(docKey))}
              type="button"
              className="craft-control inline-flex items-center h-7 px-3 text-meta font-medium rounded-shape-lg bg-foreground/[0.02] shadow-minimal hover:bg-foreground/[0.04] transition-colors"
            >
              {t("common.learnMore")}
            </button>
          ))}
          {!prioritizeAction && children}
        </EmptyContent>
      )}
    </Empty>
  )
}
