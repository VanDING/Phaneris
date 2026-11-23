
import { isValidElement, type ReactElement, type ReactNode } from 'react'

/** Translate the legacy child-as-trigger call sites into Base UI's render contract. */
export function overlayRender(asChild: boolean | undefined, children: ReactNode) {
  return asChild && isValidElement(children)
    ? { render: children, children: undefined }
    : { children } satisfies { render?: ReactElement; children?: ReactNode }
}
