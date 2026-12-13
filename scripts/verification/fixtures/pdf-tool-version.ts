import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Keep the offline generator and library probes on the shipped PDF tool's exact pin. */
export function pdfToolPypdfVersion(): string {
  const tool = resolve(import.meta.dir, '../../../apps/electron/resources/scripts/pdf_tool.py')
  const pin = readFileSync(tool, 'utf8').match(/^#\s*["']pypdf==(\d+\.\d+\.\d+)["'],?\s*$/m)
  if (!pin) throw new Error('Expected an exact pypdf version in pdf_tool.py script metadata')
  return pin[1]!
}
