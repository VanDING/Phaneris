/**
 * ConfigStore — workspace-scoped messaging config.json persistence.
 *
 * Stored at `{storageDir}/config.json`. Shape is `MessagingConfig`.
 */

import {
  readFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from '@phaneris/shared/utils/files'
import { DEFAULT_MESSAGING_CONFIG, type MessagingConfig, type MessagingLogger } from './types'

const NOOP_LOGGER: MessagingLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => NOOP_LOGGER,
}

export class ConfigStore {
  private readonly dirPath: string
  private readonly filePath: string
  private readonly log: MessagingLogger
  private config: MessagingConfig
  private changeListener?: () => void

  constructor(storageDir: string, logger: MessagingLogger = NOOP_LOGGER) {
    this.dirPath = storageDir
    this.filePath = join(storageDir, 'config.json')
    this.log = logger
    this.config = this.load()
  }

  get(): MessagingConfig {
    return structuredClone(this.config)
  }

  onChange(fn: () => void): void { this.changeListener = fn }

  update(partial: Partial<MessagingConfig>): MessagingConfig {
    const next: MessagingConfig = {
      enabled: partial.enabled ?? this.config.enabled,
      platforms: {
        ...this.config.platforms,
        ...(partial.platforms ?? {}),
      },
    }
    this.save(structuredClone(next))
    return this.get()
  }

  private load(): MessagingConfig {
    try {
      if (existsSync(this.filePath)) {
        const raw = readFileSync(this.filePath, 'utf-8')
        const parsed = JSON.parse(raw) as Partial<MessagingConfig>
        if (typeof parsed.enabled !== 'boolean' || !parsed.platforms || typeof parsed.platforms !== 'object' || Array.isArray(parsed.platforms)) {
          throw new Error('Invalid messaging configuration')
        }
        return { enabled: parsed.enabled, platforms: parsed.platforms }
      }
    } catch (err) {
      this.log.error('failed to load messaging config', {
        event: 'config_load_failed',
        filePath: this.filePath,
        error: err,
      })
      throw err
    }
    return { ...DEFAULT_MESSAGING_CONFIG, platforms: {} }
  }

  private save(next: MessagingConfig): void {
    mkdirSync(this.dirPath, { recursive: true })
    atomicWriteFileSync(this.filePath, JSON.stringify(next, null, 2))
    this.config = next
    try { this.changeListener?.() }
    catch (error) { this.log.warn('config committed; change notification failed', { error }) }
  }
}
