import * as React from 'react'
import { Field as FieldPrimitive } from '@base-ui/react/field'
import { cn } from '@/lib/utils'

export interface FieldOptions {
  id?: string
  description?: React.ReactNode
  error?: React.ReactNode
  'aria-describedby'?: string
  'aria-invalid'?: React.AriaAttributes['aria-invalid']
}

export const Field = FieldPrimitive.Root

/** Keep IDs available for descriptions outside the control, such as character counts. */
export function useField({ id, description, error, 'aria-describedby': describedBy, 'aria-invalid': invalid }: FieldOptions) {
  const generatedId = React.useId()
  const controlId = id ?? generatedId
  const descriptionId = description ? `${controlId}-description` : undefined
  const errorId = error ? `${controlId}-error` : undefined
  const ids = [...new Set([describedBy, descriptionId, errorId].filter(Boolean).join(' ').split(/\s+/).filter(Boolean))]
  return {
    id: controlId, descriptionId, errorId,
    controlProps: { id: controlId, 'aria-describedby': ids.join(' ') || undefined, 'aria-invalid': error ? true as const : invalid },
  }
}

export function FieldHeader({ id, label, description, descriptionId }: {
  id: string; label?: React.ReactNode; description?: React.ReactNode; descriptionId?: string
}) {
  if (!label && !description) return null
  return <div className="craft-field-header">
    {label && <FieldPrimitive.Label htmlFor={id} className="craft-field-label">{label}</FieldPrimitive.Label>}
    {description && <FieldPrimitive.Description id={descriptionId} className="craft-field-description">{description}</FieldPrimitive.Description>}
  </div>
}

export function FieldError({ id, children, className }: { id?: string; children?: React.ReactNode; className?: string }) {
  return children ? <FieldPrimitive.Error match={true} id={id} className={cn('craft-field-error', className)}>{children}</FieldPrimitive.Error> : null
}
