/**
 * SettingsUIConstants
 *
 * Centralized style definitions for consistent settings UI appearance.
 */

export const settingsUI = {
  selectColumn: 'min-w-0 w-60 max-w-full shrink-0 @min-[449px]/panel:max-w-[55%]',
  selectTrigger: 'h-control-md py-0',

  /** Label style for setting titles */
  label: 'text-body font-medium text-text-primary',

  /** Description style for setting subtitles */
  description: 'text-body leading-relaxed text-text-secondary',

  /** Smaller description for compact contexts (e.g., menu options) */
  descriptionSmall: 'text-meta text-text-secondary',

  /** Gap between label and description (applied to description as margin-top) */
  labelDescriptionGap: 'mt-1',

  /** Gap for label group containers (applied as space-y) */
  labelGroup: 'space-y-1',
}
