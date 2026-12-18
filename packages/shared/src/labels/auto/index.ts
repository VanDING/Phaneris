export type { AutoLabelMatch } from './types.ts'
export {
  evaluateAutoLabels,
  collectAutoLabelRules,
  autoLabelMatchToEntry,
  newAutoLabelEntries,
} from './evaluator.ts'
export { normalizeValue } from './normalize.ts'
export { validateAutoLabelRule } from './validation.ts'
