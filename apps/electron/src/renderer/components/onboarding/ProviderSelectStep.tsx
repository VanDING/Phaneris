import { useTranslation } from "react-i18next"
import { ChevronRight, Key, Monitor, Network } from "@phaneris/ui/icons"
import { PhanerisSymbol } from "@/components/icons/PhanerisSymbol"
import { providerIcons } from "@/lib/provider-icons"
import { cn } from "@/lib/utils"
import { StepHeader } from "./primitives"

const subscriptions = [
  { id: 'claude', icon: providerIcons.anthropic, label: 'claudeProMax', detail: 'claudeProMaxDesc' },
  { id: 'chatgpt', icon: providerIcons.openai, label: 'codexChatGPT', detail: 'codexChatGPTDesc' },
  { id: 'copilot', icon: providerIcons.copilot, label: 'githubCopilot', detail: 'githubCopilotDesc' },
  { id: 'xai', icon: providerIcons.xai, label: 'xai', detail: 'xaiDesc' },
  { id: 'kimi', icon: providerIcons.kimi, label: 'kimi', detail: 'kimiDesc' },
  { id: 'radius', icon: Network, label: 'radius', detail: 'radiusDesc' },
] as const

const otherConnections = [
  { id: 'openrouter', icon: providerIcons.openrouter, label: 'openrouter', detail: 'openrouterDesc' },
  { id: 'api_key', icon: Key, label: 'otherProvider', detail: 'apiKeyDesc' },
  { id: 'local', icon: Monitor, label: 'localModel', detail: 'localDesc' },
] as const

type ProviderOption = (typeof subscriptions | typeof otherConnections)[number]
export type ProviderChoice = ProviderOption['id']

interface ProviderSelectStepProps {
  embedded?: boolean
  onSelect: (choice: ProviderChoice) => void
  onSkip?: () => void
}

export function ProviderSelectStep({ onSelect, onSkip, embedded }: ProviderSelectStepProps) {
  const { t } = useTranslation()

  function providerButton({ id, icon: Icon, label, detail }: ProviderOption) {
    return (
      <button
        key={id}
        type="button"
        data-provider={id}
        onClick={() => onSelect(id)}
        className="craft-control motion-content group flex min-w-0 items-center gap-3 rounded-lg px-3 py-3 text-left text-foreground transition-colors hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center">
          {typeof Icon === 'string'
            ? <img src={Icon} alt="" className="provider-icon-monochrome size-6 object-contain" />
            : <Icon className="size-5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium leading-snug">{t(`onboarding.providerSelect.${label}`)}</span>
          <span className="mt-0.5 block text-meta leading-snug text-muted-foreground">{t(`onboarding.providerSelect.${detail}`)}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground group-focus-visible:text-foreground" />
      </button>
    )
  }

  return (
    <div className="@container/connect w-full max-w-[58rem] py-6">
      {!embedded && <header className="mb-7 flex items-center gap-4">
        <PhanerisSymbol aria-hidden="true" className="size-10 shrink-0 text-accent" />
        <StepHeader centered={false} title={t("onboarding.providerSelect.title")} description={t("onboarding.providerSelect.description")} />
      </header>}

      <div className="grid gap-6 @min-[46rem]/connect:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        {[
          { label: 'subscriptions', options: subscriptions },
          { label: 'otherConnections', options: otherConnections },
        ].map(({ label, options }) => (
          <section key={label} aria-label={t(`onboarding.providerSelect.${label}`)} className="min-w-0">
            <h2 className="mb-2 text-body font-semibold text-foreground">{t(`onboarding.providerSelect.${label}`)}</h2>
            <div className={cn("grid rounded-xl border border-border bg-background p-1.5",
              options === subscriptions && "@min-[27rem]/connect:grid-cols-2")}>
              {options.map(providerButton)}
            </div>
          </section>
        ))}
      </div>

      {onSkip && (
        <button type="button" onClick={onSkip} className="craft-control mt-5 rounded text-meta text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t("onboarding.providerSelect.setupLater")}
        </button>
      )}
    </div>
  )
}
