/**
 * Empty state for the session list and pages library. Management lists share
 * ResourceEmptyState with their primary pane.
 */

import * as React from 'react'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle, EmptyDescription, EmptyContent } from './empty'

export interface EntityListEmptyScreenProps {
  icon: React.ReactNode
  title: string
  description: string
  children?: React.ReactNode
  className?: string
}

export function EntityListEmptyScreen({
  icon,
  title,
  description,
  children,
  className = 'flex-1',
}: EntityListEmptyScreenProps) {
  return (
    <Empty className={className}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {icon}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  )
}
