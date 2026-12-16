import { describe, expect, it } from 'bun:test'
import zh from '../../../../../../packages/shared/src/i18n/locales/zh-Hans.json'
import { DECISION_LAYER_FEATURES, RETIRED_DECISION_FEATURES } from '@phaneris/shared/decisions/settings'
import { SETTINGS_PAGES, settingsDestination } from '../../../shared/settings-registry'
import { decisionGroups } from './decision-features'
import { searchSettings } from './settings-search'

const translate = (key: string) => zh[key as keyof typeof zh] ?? key
const find = (query: string, proxy = true, server = false) => searchSettings(query, translate, { proxy, server })

describe('settings directory', () => {
  it('keeps previous section URLs and gives large groups their own entries', () => {
    const pages = SETTINGS_PAGES.filter((page) => settingsDestination(page.id) === page.id)
    expect(pages.map((page) => page.id)).toEqual([
      'preferences',
      'usage',
      'app',
      'appearance',
      'ai',
      'decisions',
      'tools',
      'shortcuts',
      'workspace',
      'defaults',
      'permissions',
      'labels',
      'messaging',
    ])
    expect(settingsDestination('input')).toBe('app')
    expect(settingsDestination('server')).toBe('app')
    expect(settingsDestination('display')).toBe('appearance')
    for (const page of pages) {
      expect(find(translate(page.labelKey))[0]).toMatchObject({ id: page.id, key: '' })
    }
  })
  it('ranks whole page names before partial results and preserves individual field matches', () => {
    expect(find('模型')[0]?.id).toBe('ai')
    expect(find('决策辅助')[0]?.id).toBe('decisions')
    expect(find('模型').some((item) => item.key === 'settings.ai.utility.model')).toBe(true)
    expect(find(' CALL_LLM ')[0]?.key).toBe('settings.ai.utility.model')
    expect(find('生图')[0]?.key).toBe('settings.ai.images.defaultModel')
    expect(find('缓存与运行优化')[0]?.id).toBe('ai')
    expect(find('后台决策超时')[0]?.id).toBe('decisions')
    expect(find('保留完整输出')[0]?.id).toBe('tools')
    expect(find('辅助模型')[0]?.key).toBe('settings.ai.utility.title')
    expect(find('上下文管理')[0]?.key).toBe('settings.ai.context.title')
  })
  it('indexes each supported decision exactly once', () => {
    const toggles = decisionGroups.flatMap((group) => group.toggles)
    expect(toggles.map((item) => item.feature).sort()).toEqual(
      DECISION_LAYER_FEATURES.filter((key) => !RETIRED_DECISION_FEATURES.includes(key)).sort()
    )
    for (const { label, description } of toggles) {
      expect(translate(description)).not.toBe(description)
      expect(find(translate(label))[0]).toMatchObject({ id: 'decisions', key: label })
    }
  })
  it('matches translated channel names and respects proxy and remote access availability', () => {
    expect(find('微信')[0]?.key).toBe('settings.messaging.wechat.title')
    expect(find('企业微信')[0]?.key).toBe('settings.messaging.wecom.title')
    expect(find('飞书')[0]?.key).toBe('settings.messaging.lark.title')
    expect(find('绕过规则')[0]?.id).toBe('app')
    expect(find('绕过规则', false, true)).toEqual([])
    expect(find('端口')).toEqual([])
    expect(find('端口', false, true)[0]?.id).toBe('app')
    expect(find('网络', false, false)).toEqual([])
  })
})
