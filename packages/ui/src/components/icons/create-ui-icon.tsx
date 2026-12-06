import { forwardRef, type ReactNode } from 'react'
import type { IconProps } from './types'

/** The two drawings share one accessible SVG and inherit the control's ink. */
export function createUiIcon(name: string, normal: ReactNode, selected?: ReactNode) {
  const Icon = forwardRef<SVGSVGElement, IconProps>(function UiIcon(
    { size = 24, className, children, ...props }, ref,
  ) {
    const labelled = props['aria-label'] || props['aria-labelledby'] || children || props.role
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden={labelled ? undefined : true}
        {...props}
        ref={ref}
        className={className}
        data-ui-icon={name}
      >
        {selected ? (
          <>
            <g data-variant="duocolor">{normal}</g>
            <g data-variant="duotone" display="none">{selected}</g>
          </>
        ) : normal}
        {children}
      </svg>
    )
  })
  Icon.displayName = `Coolicon(${name})`
  return Icon
}
