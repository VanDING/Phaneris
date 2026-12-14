import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { ScrollArea } from '@/components/ui/scroll-area'
import { routes } from '@/lib/navigate'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import PersonalUsageSection from './PersonalUsageSection'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'usage',
}

export default function UsageSettingsPage() {
  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('usage')} />} />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="settings-page-body usage-page">
            <PersonalUsageSection />
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
