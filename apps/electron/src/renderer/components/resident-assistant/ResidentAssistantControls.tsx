import { useAtomValue, useSetAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { PanelRight, Search } from '@phaneris/ui/icons'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'
import { StyledDropdownMenuItem } from '@/components/ui/styled-dropdown'
import { residentNavigationAtom, residentTaskPanelsAtom, updateResidentDockAtom } from './resident-navigation'

export function ResidentAssistantControls({ workspaceId, menu = false, onFind }: { workspaceId: string; menu?: boolean; onFind?: () => void }) {
  const { t } = useTranslation()
  const presentation = useAtomValue(residentNavigationAtom)
  const panel = useAtomValue(residentTaskPanelsAtom)[workspaceId]
  const update = useSetAtom(updateResidentDockAtom)
  const visible = presentation?.workspaceId === workspaceId && presentation.open
  const open = !!panel?.open && visible
  const toggle = () => update(workspaceId, { open: !open, expanded: false })
  if (menu) return <>{onFind && <StyledDropdownMenuItem onClick={onFind}><Search />{t('fileReader.findInChat')}</StyledDropdownMenuItem>}<StyledDropdownMenuItem data-testid="resident-details-trigger" onClick={toggle}>
    <PanelRight />{t('contentPanel.workbench')}
  </StyledDropdownMenuItem></>
  return <>{onFind && <SessionHeaderIconButton tooltip={t('fileReader.findInChat')} onClick={onFind}><Search /></SessionHeaderIconButton>}<SessionHeaderIconButton data-testid="resident-details-trigger"
    tooltip={t('contentPanel.workbench')} active={open} aria-expanded={open} aria-controls={open ? 'resident-workbench' : undefined}
    onClick={toggle}><PanelRight /></SessionHeaderIconButton></>
}
