import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Issue #840: Base UI puts `data-popup-open` on the trigger button.
// The named group lets the nested chevron respond to its trigger's state.
const files = [
  join(__dirname, '../AcceptPlanDropdown.tsx'),
  join(__dirname, '../CompactAcceptPlanDrawer.tsx'),
]

describe('Accept-Plan chevron rotates on open (issue #840)', () => {
  for (const file of files) {
    it(`${file}: trigger has group/accept and chevron uses the named group-data variant`, () => {
      const src = readFileSync(file, 'utf8')
      expect(src).toContain('group/accept')
      expect(src).toContain('group-data-popup-open/accept:rotate-180')
      expect(src).not.toMatch(/\sdata-popup-open:rotate-180\b/)
    })
  }
})
