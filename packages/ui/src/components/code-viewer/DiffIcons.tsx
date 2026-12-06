import { Columns2, Rows, TextColor } from '../icons/coolicons'

interface IconProps {
  className?: string
}

export function DiffSplitIcon({ className }: IconProps) {
  return <Columns2 size={16} className={className} />
}

export function DiffUnifiedIcon({ className }: IconProps) {
  return <Rows size={16} className={className} />
}

export function DiffBackgroundIcon({ className }: IconProps) {
  return <TextColor size={16} className={className} />
}
