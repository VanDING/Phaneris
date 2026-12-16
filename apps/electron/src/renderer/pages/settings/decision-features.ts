import type { DecisionLayerFeature } from '@phaneris/shared/decisions/settings'

interface DecisionGroup {
  title: string
  toggles: Array<{ feature: DecisionLayerFeature; label: string; description: string }>
}

/** The settings page and directory search share the same active features. */
export const decisionGroups: DecisionGroup[] = [
  {
    title: 'settings.ai.decisions.groupAgent',
    toggles: [
      {
        feature: 'decideTool',
        label: 'settings.ai.decisions.featureDecideTool',
        description: 'settings.ai.decisions.featureDecideToolDesc',
      },
      {
        feature: 'suggestions',
        label: 'settings.ai.decisions.featureSuggestions',
        description: 'settings.ai.decisions.featureSuggestionsDesc',
      },
    ],
  },
  {
    title: 'settings.ai.decisions.groupConversation',
    toggles: [
      {
        feature: 'turnOutcome',
        label: 'settings.ai.decisions.featureTurnOutcome',
        description: 'settings.ai.decisions.featureTurnOutcomeDesc',
      },
      {
        feature: 'smartTitles',
        label: 'settings.ai.decisions.featureSmartTitles',
        description: 'settings.ai.decisions.featureSmartTitlesDesc',
      },
    ],
  },
  {
    title: 'settings.ai.decisions.groupPermissions',
    toggles: [
      {
        feature: 'guardedMode',
        label: 'settings.ai.decisions.featureGuardedMode',
        description: 'settings.ai.decisions.featureGuardedModeDesc',
      },
      {
        feature: 'riskBadges',
        label: 'settings.ai.decisions.featureRiskBadges',
        description: 'settings.ai.decisions.featureRiskBadgesDesc',
      },
    ],
  },
  {
    title: 'settings.ai.decisions.groupAutomations',
    toggles: [
      {
        feature: 'semanticLabels',
        label: 'settings.ai.decisions.featureSemanticLabels',
        description: 'settings.ai.decisions.featureSemanticLabelsDesc',
      },
      {
        feature: 'automationConditions',
        label: 'settings.ai.decisions.featureAutomationConditions',
        description: 'settings.ai.decisions.featureAutomationConditionsDesc',
      },
      {
        feature: 'taskVerdicts',
        label: 'settings.ai.decisions.featureTaskVerdicts',
        description: 'settings.ai.decisions.featureTaskVerdictsDesc',
      },
      {
        feature: 'taskRepairs',
        label: 'settings.ai.decisions.featureTaskRepairs',
        description: 'settings.ai.decisions.featureTaskRepairsDesc',
      },
    ],
  },
]
