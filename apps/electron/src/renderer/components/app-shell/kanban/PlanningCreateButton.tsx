import { Plus } from '@phaneris/ui/icons'
import { Button } from '@/components/ui/button'

export function PlanningCreateButton({ label, labelClassName, onClick, disabled }: {
  label: string
  labelClassName?: string
  onClick: () => void
  disabled?: boolean
}) {
  return <Button variant="outline" size="sm" aria-label={label} disabled={disabled} onClick={onClick}
    className="gap-1.5 border-border text-label not-focus-visible:shadow-none">
    <Plus aria-hidden="true" />
    <span className={labelClassName}>{label}</span>
  </Button>
}
