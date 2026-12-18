/**
 * Auto-Label Evaluator
 *
 * Regex flow:
 * 1. Strip code blocks from message (avoid matching inside code)
 * 2. Walk the label tree, collect all labels with autoRules
 * 3. For each rule: run regex with forced 'g' flag, substitute capture groups
 * 4. Plain labels (no valueType) are presence-only: the bare label id, from the
 *    first match. Valued labels normalize the extracted value by valueType; a value
 *    set_session_labels would reject (a word on a number label) applies the bare label.
 * 5. Deduplicate matches by meaning (LabelEntrySet: a plain label once, a value
 *    once; `string` values fold case) against each other and the session's entries,
 *    and drop a bare match of a label that also matched with a value
 * 6. Cap the new matches at MAX_MATCHES_PER_MESSAGE to prevent label explosion
 * 7. Return array of AutoLabelMatch ready for session storage (merge with the
 *    session's labels through newAutoLabelEntries)
 */

import type { LabelConfig, AutoLabelRule, RegexAutoLabelRule } from '../types.ts'
import { isRegexAutoLabelRule } from '../types.ts'
import { LabelEntrySet, validateLabelValue } from '../values.ts'
import { foldsValueCase } from '../canonical.ts'
import type { AutoLabelMatch } from './types.ts'
import { normalizeValue } from './normalize.ts'

/** Maximum number of auto-label matches per message to prevent label explosion from pasted logs/data */
const MAX_MATCHES_PER_MESSAGE = 10

/**
 * Recursively collect all labels that have autoRules defined.
 * Walks the entire label tree depth-first.
 */
export function collectAutoLabelRules(labels: LabelConfig[]): Array<{
  label: LabelConfig
  rule: AutoLabelRule
}> {
  const result: Array<{ label: LabelConfig; rule: AutoLabelRule }> = []

  function walk(nodes: LabelConfig[]) {
    for (const label of nodes) {
      if (label.autoRules) {
        for (const rule of label.autoRules) {
          if (isRegexAutoLabelRule(rule)) result.push({ label, rule })
        }
      }
      if (label.children) {
        walk(label.children)
      }
    }
  }

  walk(labels)
  return result
}

/**
 * Strip fenced code blocks and inline code from message text.
 * Prevents regex patterns from matching inside code examples, logs, etc.
 */
function stripCodeBlocks(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, '')  // fenced code blocks
    .replace(/`[^`]+`/g, '')          // inline code
}

/**
 * The value a rule stores on `label`, by the rules `set_session_labels` enforces: plain labels (no
 * `valueType`) are presence-only, so captures and `valueTemplate` are ignored on
 * them; a valued label's value must be valid for its type (a word captured for a number label is
 * not). Without a value the bare label id is applied.
 */
function ruleValue(label: LabelConfig, raw: string | undefined): string {
  if (!label.valueType || !raw) return ''
  const value = normalizeValue(raw, label.valueType)
  return validateLabelValue(value, label.valueType) ? value : ''
}

/** Session label entry: `id::value` for a valued match, the bare label id otherwise. */
function labelEntry(labelId: string, value: string): string {
  return value ? `${labelId}::${value}` : labelId
}

/**
 * Session label entry for a match. Sessions written by older versions may carry `id::` for an
 * empty value, or values on plain labels; LabelEntrySet counts those as this entry.
 */
export function autoLabelMatchToEntry(match: AutoLabelMatch): string {
  return labelEntry(match.labelId, match.value)
}

/**
 * The entries `matches` add to a session that already carries `existing`: nothing the session has by
 * meaning (see LabelEntrySet, with the tree's value-case rule), each new entry once, valued matches
 * before bare ones (so a label matched both ways is applied once, with its value).
 */
export function newAutoLabelEntries(existing: readonly string[], matches: readonly AutoLabelMatch[], labels: LabelConfig[]): string[] {
  const present = new LabelEntrySet(existing, foldsValueCase(labels))
  const added: string[] = []
  for (const match of [...matches.filter(m => m.value), ...matches.filter(m => !m.value)]) {
    const entry = autoLabelMatchToEntry(match)
    if (present.has(entry)) continue
    present.add(entry)
    added.push(entry)
  }
  return added
}

/**
 * Evaluate all REGEX auto-label rules against a user message (synchronous).
 * Returns deduplicated matches with normalized values, capped at MAX_MATCHES_PER_MESSAGE.
 *
 * @param message - The user's message text to scan
 * @param labels - The workspace label tree (from config)
 * @param existing - The session's label entries: matches it already has are skipped, so they
 *   never use up the cap
 */
export function evaluateAutoLabels(
  message: string,
  labels: LabelConfig[],
  existing: readonly string[] = [],
): AutoLabelMatch[] {
  // Strip code blocks before scanning to avoid matching inside code
  const cleanMessage = stripCodeBlocks(message)

  const rules = collectAutoLabelRules(labels)
  const matches: AutoLabelMatch[] = []
  // One match per plain label and per value, across all rules and the session's entries (see LabelEntrySet)
  const seen = new LabelEntrySet(existing, foldsValueCase(labels))

  for (const { label, rule } of rules) {
    // Stop if we've hit the match limit
    if (matches.length >= MAX_MATCHES_PER_MESSAGE) break

    const ruleMatches = evaluateRegexRule(cleanMessage, label, rule)

    // Deduplicate and add to results (respecting match limit)
    for (const match of ruleMatches) {
      if (matches.length >= MAX_MATCHES_PER_MESSAGE) break

      const entry = autoLabelMatchToEntry(match)
      if (seen.has(entry)) continue
      seen.add(entry)
      matches.push(match)
    }
  }

  // A label that matched both with and without a value is applied once, with its value
  const valuedIds = new Set(matches.filter(m => m.value).map(m => m.labelId))
  return matches.filter(m => m.value || !valuedIds.has(m.labelId))
}

/**
 * Evaluate a regex-based auto-label rule.
 * Always enforces the 'g' flag to prevent infinite exec() loops.
 * Uses single-pass $N substitution to prevent injection.
 */
function evaluateRegexRule(
  message: string,
  label: LabelConfig,
  rule: RegexAutoLabelRule
): AutoLabelMatch[] {
  const matches: AutoLabelMatch[] = []

  try {
    // Ensure global flag is always present to prevent infinite exec() loops
    const flags = rule.flags
      ? (rule.flags.includes('g') ? rule.flags : rule.flags + 'g')
      : 'gi'
    const regex = new RegExp(rule.pattern, flags)
    let match: RegExpExecArray | null

    while ((match = regex.exec(message)) !== null) {
      // Single-pass $N substitution: prevents injection where captured text
      // contains $N patterns that would be double-substituted
      // Without a template: the first group, or the whole match for a pattern without groups (an
      // optional group that took no part leaves no value rather than the matched keyword).
      const raw = rule.valueTemplate
        ? rule.valueTemplate.replace(/\$(\d+)/g, (_, n) => match![parseInt(n)] ?? '')
        : match.length > 1 ? match[1] : match[0]

      matches.push({
        labelId: label.id,
        value: ruleValue(label, raw),
        matchedText: match[0],
      })

      // A plain label is presence-only: its first match says everything
      if (!label.valueType) break

      // Prevent infinite loop on zero-length matches
      if (match[0].length === 0) {
        regex.lastIndex++
      }
    }
  } catch (e) {
    // Invalid regex — skip silently (validation should catch this at config time)
    console.warn(`[AutoLabel] Invalid regex for label "${label.id}": ${rule.pattern}`, e)
  }

  return matches
}
