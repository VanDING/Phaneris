import { Menu } from '@base-ui/react/menu'
import { ContextMenu } from '@base-ui/react/context-menu'
import type { CSSProperties, ReactNode, Ref } from 'react'
import { PortalStackProvider, usePortalLayer } from '../../context/PortalStackContext'

type Position = Pick<Menu.Positioner.Props, 'side' | 'align' | 'sideOffset' | 'alignOffset' | 'collisionPadding' | 'collisionBoundary' | 'anchor'>
type MenuPopupProps = Omit<Menu.Popup.Props, 'className' | 'style' | 'children'> & Position & {
  ref?: Ref<HTMLDivElement>
  className?: string
  style?: CSSProperties
  children?: ReactNode
  isContextMenu?: boolean
  portalProps?: Menu.Portal.Props
}

/** COSS menu portal/positioner/popup composition with the workbench's inherited z-index. */
export function MenuPopup({
  side, align, sideOffset, alignOffset, collisionPadding, collisionBoundary, anchor,
  ref, className, style, children, isContextMenu, portalProps, ...props
}: MenuPopupProps) {
  const layer = usePortalLayer('dropdown', className)
  const zIndex = style?.zIndex ?? layer
  const position = { side, align, sideOffset, alignOffset, collisionPadding, collisionBoundary, anchor }
  const Positioner = isContextMenu ? ContextMenu.Positioner : Menu.Positioner

  return (
    <Menu.Portal {...portalProps}>
      <Positioner {...position} className="isolate" style={{ zIndex }}>
        <Menu.Popup ref={ref} className={className} style={style} {...props}>
          <PortalStackProvider layer={String(zIndex)}>{children}</PortalStackProvider>
        </Menu.Popup>
      </Positioner>
    </Menu.Portal>
  )
}
