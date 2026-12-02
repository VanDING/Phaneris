/**
 * Theme Configuration
 *
 * App-level theme system with preset themes.
 * Light mode is default, with optional dark mode overrides.
 *
 * Theme sources:
 * - Read-only built-ins plus validated presets in the user themes directory.
 */

import type { ThemeDiagnostic } from './theme-manifest';
import { deriveThemeSemanticColors, themeHexColor, THEME_COLOR_POLICY, type SemanticRole } from './theme-color-policy';

/**
 * CSS color string - any valid CSS color format:
 * - Hex: #8b5cf6, #8b5cf6cc
 * - RGB: rgb(139, 92, 246), rgba(139, 92, 246, 0.8)
 * - HSL: hsl(262, 83%, 58%)
 * - OKLCH: oklch(0.58 0.22 293) (recommended)
 * - Named: purple, rebeccapurple
 */
export type CSSColor = string;

/** CSS length/value strings are passed through to CSS custom properties. */
export type CSSValue = string;

export type ThemeDepth = 'flat' | 'elevated' | 'neon' | 'glass' | 'raised';
export type ThemeDensity = 'compact' | 'comfortable' | 'cozy';
export type ThemeBorderStyle = 'solid' | 'dashed' | 'dotted' | 'double';
export type ThemeIconStrokeLinecap = 'butt' | 'round' | 'square';
export type ThemePreferenceMode = 'light' | 'dark' | 'system';
export type ThemeFontPreference = 'theme' | 'inter' | 'system';

/** Durable app-level theme preferences stored in config.json. */
export interface ThemePreferences {
  mode: ThemePreferenceMode;
  colorTheme: string;
  font: ThemeFontPreference;
}

export const DEFAULT_THEME_PREFERENCES: ThemePreferences = {
  mode: 'system',
  colorTheme: 'default',
  font: 'theme',
};

const USER_THEME_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;

/** Whether a filename stem is a safe, non-reserved user theme ID. */
export function isValidUserThemeId(id: string): boolean {
  return USER_THEME_ID_PATTERN.test(id) && !isBuiltinThemeId(id);
}

/**
 * Core theme colors (6-color semantic system)
 */
export interface ThemeColors {
  background?: CSSColor;
  foreground?: CSSColor;
  accent?: CSSColor; // Brand purple (Execute mode)
  info?: CSSColor; // Amber (Ask mode, warnings)
  success?: CSSColor; // Green
  destructive?: CSSColor; // Red

  // Optional semantic layer overrides. Omitted tokens inherit the static
  // Default palette in index.css.
  backgroundElevated?: CSSColor;
  foregroundDimmed?: CSSColor;
  secondary?: CSSColor;
  secondaryForeground?: CSSColor;
  muted?: CSSColor;
  mutedForeground?: CSSColor;
  card?: CSSColor;
  cardForeground?: CSSColor;
  popoverForeground?: CSSColor;
  border?: CSSColor;
  ring?: CSSColor;
  userMessageBubble?: CSSColor;
}

/**
 * Surface colors for specific UI regions.
 * All are optional. The native sidebar stays transparent unless `navigator`
 * is explicitly authored; other surfaces retain their CSS-level fallbacks.
 */
export interface SurfaceColors {
  paper?: CSSColor; // AI messages, cards, elevated content
  navigator?: CSSColor; // Opt-in left sidebar background
  input?: CSSColor; // Input field background
  popover?: CSSColor; // Dropdowns, modals, context menus (always solid, no transparency)
  popoverSolid?: CSSColor; // Guaranteed 100% opaque popover bg (required for scenic mode)
}

/**
 * Visual tokens beyond color. These are deliberately file-driven: the app
 * selects a theme, but does not expose a theme editor.
 */
export interface ThemeStyleTokens {
  // High-level material preset. themeToCSS expands this into low-level tokens.
  depth?: ThemeDepth;
  shadowColor?: CSSColor;
  shadowStrength?: number;
  glassBlur?: CSSValue;

  // Shape
  radius?: CSSValue;
  borderWidth?: CSSValue;
  borderStyle?: ThemeBorderStyle;

  // Typography
  fontSans?: CSSValue;
  fontSerif?: CSSValue;
  fontMono?: CSSValue;
  fontSize?: CSSValue;
  letterSpacing?: CSSValue;
  lineHeight?: CSSValue | number;

  // Icon style (same icon set; no asset replacement)
  iconStrokeWidth?: number;
  iconStrokeLinecap?: ThemeIconStrokeLinecap;

  // Global spacing scale
  density?: ThemeDensity;
}

/**
 * Theme mode - solid (default) or scenic (background image with glass panels)
 */
export type ThemeMode = 'solid' | 'scenic';

/**
 * Theme overrides - light mode default, optional dark overrides
 * App-level only (no workspace cascading)
 */
export interface ThemeOverrides extends ThemeColors, SurfaceColors, ThemeStyleTokens {
  // Optional dark mode overrides (includes both semantic and surface colors)
  dark?: ThemeColors & SurfaceColors & ThemeStyleTokens;

  /**
   * Theme mode: 'solid' (default) or 'scenic'
   * - solid: Traditional solid color backgrounds
   * - scenic: Full-window background image with glass panels
   */
  mode?: ThemeMode;

  /**
   * Background image URL for scenic mode
   * Remote URL to background image (JPEG, PNG, WebP recommended)
   * Required when mode='scenic', ignored otherwise
   */
  backgroundImage?: string;
}

/**
 * Deep merge two theme objects (source wins for defined values)
 */
const COLOR_KEYS: (keyof ThemeColors)[] = [
  'background',
  'foreground',
  'accent',
  'info',
  'success',
  'destructive',
  'backgroundElevated',
  'foregroundDimmed',
  'secondary',
  'secondaryForeground',
  'muted',
  'mutedForeground',
  'card',
  'cardForeground',
  'popoverForeground',
  'border',
  'ring',
  'userMessageBubble',
];

const SURFACE_KEYS: (keyof SurfaceColors)[] = [
  'paper',
  'navigator',
  'input',
  'popover',
  'popoverSolid',
];

const STYLE_KEYS: (keyof ThemeStyleTokens)[] = [
  'depth',
  'shadowColor',
  'shadowStrength',
  'glassBlur',
  'radius',
  'borderWidth',
  'borderStyle',
  'fontSans',
  'fontSerif',
  'fontMono',
  'fontSize',
  'letterSpacing',
  'lineHeight',
  'iconStrokeWidth',
  'iconStrokeLinecap',
  'density',
];

// Combined keys for merging (all themeable visual properties)
const ALL_THEME_KEYS = [...COLOR_KEYS, ...SURFACE_KEYS, ...STYLE_KEYS] as const;

function mergeThemes(
  base: ThemeOverrides | undefined,
  override: ThemeOverrides | undefined
): ThemeOverrides {
  if (!base) return override || {};
  if (!override) return base;

  const result: ThemeOverrides = { ...base };

  // Merge top-level visual properties.
  for (const key of ALL_THEME_KEYS) {
    if (override[key] !== undefined) {
      Object.assign(result, { [key]: override[key] });
    }
  }

  // Merge scenic mode properties
  if (override.mode !== undefined) result.mode = override.mode;
  if (override.backgroundImage !== undefined)
    result.backgroundImage = override.backgroundImage;

  // Build the dark variant from four layers. Top-level user tokens are the
  // shared base for both modes; `dark` only contains differences. This also
  // makes dark-only themes that put their palette at the top level work as
  // authored instead of inheriting Default's dark colors over it.
  if (base.dark || override.dark) {
    result.dark = {};
    for (const source of [base, base.dark, override, override.dark]) {
      if (!source) continue;
      for (const key of ALL_THEME_KEYS) {
        if (source[key] !== undefined) {
          Object.assign(result.dark, { [key]: source[key] });
        }
      }
    }
  }

  return result;
}

/**
 * Resolve theme from app-level source
 * (Workspace cascading has been removed for simplicity)
 */
export function resolveTheme(
  app?: ThemeOverrides
): ThemeOverrides {
  return mergeThemes(DEFAULT_THEME, app);
}

const DENSITY_SCALE: Record<ThemeDensity, number> = {
  compact: 0.875,
  comfortable: 1,
  cozy: 1.125,
};

const DENSITY_TOKENS: Record<ThemeDensity, {
  rowPaddingY: CSSValue;
  menuItemPaddingY: CSSValue;
  settingsRowPaddingY: CSSValue;
  activityRowPaddingY: CSSValue;
}> = {
  compact: {
    rowPaddingY: '0.625rem',
    menuItemPaddingY: '0.25rem',
    settingsRowPaddingY: '0.75rem',
    activityRowPaddingY: '0.0625rem',
  },
  comfortable: {
    rowPaddingY: '0.75rem',
    menuItemPaddingY: '0.375rem',
    settingsRowPaddingY: '0.875rem',
    activityRowPaddingY: '0.125rem',
  },
  cozy: {
    rowPaddingY: '0.875rem',
    menuItemPaddingY: '0.5rem',
    settingsRowPaddingY: '1rem',
    activityRowPaddingY: '0.1875rem',
  },
};

function depthToCSS(
  depth: ThemeDepth,
  shadowColor: CSSColor,
  shadowStrength: number,
  glassBlur: CSSValue
): string[] {
  const strength = Math.max(0, Math.min(1, shadowStrength));
  const soft = Math.round(strength * 100);
  const faint = Math.round(strength * 55);
  const color = 'var(--theme-shadow-color)';
  const border = 'var(--border)';

  const vars = [
    `--theme-depth: ${depth};`,
    `--theme-shadow-color: ${shadowColor};`,
    `--theme-shadow-strength: ${strength};`,
    `--theme-backdrop-blur: ${depth === 'glass' ? glassBlur : '0px'};`,
  ];

  switch (depth) {
    case 'flat':
      // Cards remain flat; menus and dialogs gain only enough depth to
      // separate them from the page beneath them.
      vars.push(
        `--shadow-minimal: 0 0 0 var(--edge-hairline) ${border};`,
        `--shadow-middle: 0 0 0 var(--edge-hairline) ${border}, 0 4px 12px color-mix(in srgb, ${color} ${faint}%, transparent);`,
        `--shadow-strong: 0 0 0 var(--edge-hairline) ${border}, 0 16px 48px color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-modal-small: 0 0 0 var(--edge-hairline) ${border}, 0 8px 24px color-mix(in srgb, ${color} ${soft}%, transparent);`
      );
      break;
    case 'neon':
      vars.push(
        `--shadow-minimal: 0 0 0 var(--edge-hairline) ${border}, 0 0 10px color-mix(in srgb, ${color} ${faint}%, transparent);`,
        `--shadow-middle: 0 0 0 var(--edge-hairline) ${border}, 0 0 18px color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-strong: 0 0 0 var(--edge-hairline) ${border}, 0 0 30px color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-modal-small: 0 0 0 var(--edge-hairline) ${border}, 0 0 36px color-mix(in srgb, ${color} ${soft}%, transparent);`
      );
      break;
    case 'glass':
      vars.push(
        `--shadow-minimal: 0 0 0 var(--edge-hairline) color-mix(in srgb, white 20%, ${border}), 0 8px 24px color-mix(in srgb, ${color} ${faint}%, transparent);`,
        `--shadow-middle: 0 0 0 var(--edge-hairline) color-mix(in srgb, white 24%, ${border}), 0 12px 32px color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-strong: 0 0 0 var(--edge-hairline) color-mix(in srgb, white 28%, ${border}), 0 20px 48px color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-modal-small: 0 0 0 var(--edge-hairline) color-mix(in srgb, white 28%, ${border}), 0 24px 64px color-mix(in srgb, ${color} ${soft}%, transparent);`
      );
      break;
    case 'raised':
      // Raised themes use a hard-edged shadow, but still honor the declared
      // strength instead of turning the shadow color fully opaque.
      vars.push(
        `--shadow-minimal: 0 0 0 var(--edge-hairline) ${border}, 3px 3px 0 color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-middle: 0 0 0 var(--edge-hairline) ${border}, 4px 4px 0 color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-strong: 0 0 0 var(--edge-hairline) ${border}, 6px 6px 0 color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-modal-small: 0 0 0 var(--edge-hairline) ${border}, 8px 8px 0 color-mix(in srgb, ${color} ${soft}%, transparent);`
      );
      break;
    case 'elevated':
    default:
      vars.push(
        `--shadow-minimal: 0 0 0 var(--edge-hairline) ${border}, 0 1px 2px color-mix(in srgb, ${color} ${faint}%, transparent), 0 3px 6px color-mix(in srgb, ${color} ${faint}%, transparent);`,
        `--shadow-middle: 0 0 0 var(--edge-hairline) ${border}, 0 4px 12px color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-strong: 0 0 0 var(--edge-hairline) ${border}, 0 12px 32px color-mix(in srgb, ${color} ${soft}%, transparent);`,
        `--shadow-modal-small: 0 0 0 var(--edge-hairline) ${border}, 0 18px 48px color-mix(in srgb, ${color} ${soft}%, transparent);`
      );
      break;
  }

  return vars;
}

/**
 * Generate CSS variable declarations from theme
 * @param theme - Resolved theme object
 * @param isDark - Whether to apply dark mode overrides
 * @returns CSS string with variable declarations
 */
export function themeToCSS(theme: ThemeOverrides, isDark: boolean = false): string {
  const vars: string[] = [];

  // Get effective colors (merge dark overrides if in dark mode)
  const colors: ThemeColors & SurfaceColors & ThemeStyleTokens =
    isDark && theme.dark ? { ...theme, ...theme.dark } : theme;

  // Semantic color variables
  if (colors.background) vars.push(`--background: ${colors.background};`);
  if (colors.foreground) {
    vars.push(`--foreground: ${colors.foreground};`);
  }
  if (colors.accent) {
    vars.push(`--accent: ${colors.accent};`);
  }
  if (colors.info) vars.push(`--info: ${colors.info};`);
  if (colors.success) vars.push(`--success: ${colors.success};`);
  if (colors.destructive) vars.push(`--destructive: ${colors.destructive};`);

  const semanticColorVars: [keyof ThemeColors, string][] = [
    ['backgroundElevated', '--background-elevated'],
    ['foregroundDimmed', '--foreground-dimmed'],
    ['secondary', '--secondary'],
    ['secondaryForeground', '--secondary-foreground'],
    ['muted', '--muted'],
    ['mutedForeground', '--muted-foreground'],
    ['card', '--card'],
    ['cardForeground', '--card-foreground'],
    ['popoverForeground', '--popover-foreground'],
    ['border', '--border'],
    ['ring', '--ring'],
    ['userMessageBubble', '--user-message-bubble'],
  ];
  for (const [key, cssVar] of semanticColorVars) {
    if (colors[key]) vars.push(`${cssVar}: ${colors[key]};`);
  }

  // Emit only authored surface overrides; omitted surfaces keep the static
  // Default baseline. Navigator remains an explicit opt-in for native sidebars.
  if (colors.paper) vars.push(`--paper: ${colors.paper};`);
  if (colors.navigator) vars.push(`--navigator: ${colors.navigator};`);
  if (colors.input) vars.push(`--input: ${colors.input};`);
  if (colors.popover) vars.push(`--popover: ${colors.popover};`);
  if (colors.popoverSolid) vars.push(`--popover-solid: ${colors.popoverSolid};`);

  // L2/L4/L5/L6 direct tokens
  if (colors.radius) {
    vars.push(`--theme-radius: ${colors.radius};`);
    // Theme shape is the shared baseline. Native shell roles may adapt Default
    // to the host's corners; authored themes retain this radius on every host.
    vars.push(`--theme-panel-radius: ${colors.radius};`);
  }
  if (colors.borderWidth) vars.push(`--theme-border-width: ${colors.borderWidth};`);
  if (colors.borderStyle) vars.push(`--theme-border-style: ${colors.borderStyle};`);
  if (colors.fontSans) vars.push(`--font-sans: ${colors.fontSans};`);
  if (colors.fontSerif) vars.push(`--font-serif: ${colors.fontSerif};`);
  if (colors.fontMono) vars.push(`--font-mono: ${colors.fontMono};`);
  if (colors.fontSize) vars.push(`--font-size-base: ${colors.fontSize};`);
  if (colors.letterSpacing) vars.push(`--tracking-normal: ${colors.letterSpacing};`);
  if (colors.lineHeight !== undefined) vars.push(`--line-height-base: ${colors.lineHeight};`);
  if (colors.iconStrokeWidth !== undefined) vars.push(`--icon-stroke-width: ${colors.iconStrokeWidth};`);
  if (colors.iconStrokeLinecap) vars.push(`--icon-stroke-linecap: ${colors.iconStrokeLinecap};`);
  if (colors.density) {
    // Do not mutate Tailwind's global --spacing foundation: doing so also
    // resizes icons, hit targets, widths and transforms. Components that opt
    // into semantic density can consume these dedicated theme variables.
    const density = DENSITY_TOKENS[colors.density];
    vars.push(`--theme-density: ${colors.density};`);
    vars.push(`--theme-density-scale: ${DENSITY_SCALE[colors.density]};`);
    vars.push(`--theme-row-padding-y: ${density.rowPaddingY};`);
    vars.push(`--theme-menu-item-padding-y: ${density.menuItemPaddingY};`);
    vars.push(`--theme-settings-row-padding-y: ${density.settingsRowPaddingY};`);
    vars.push(`--theme-activity-row-padding-y: ${density.activityRowPaddingY};`);
  }

  // Expand the high-level depth model only when the file authors at least one
  // depth/material token. A color-only partial theme should inherit the exact
  // built-in shadow baseline rather than silently replacing it.
  const ownsDepth = colors.depth !== undefined
    || colors.shadowColor !== undefined
    || colors.shadowStrength !== undefined
    || colors.glassBlur !== undefined;
  if (ownsDepth) {
    const depth = colors.depth || 'elevated';
    const shadowColor = colors.shadowColor || 'black';
    const shadowStrength = colors.shadowStrength ?? (isDark ? 0.18 : 0.1);
    const glassBlur = colors.glassBlur || '20px';
    vars.push(...depthToCSS(depth, shadowColor, shadowStrength, glassBlur));
  }

  // Theme mode (background image is set directly on document.documentElement.style
  // to avoid style sheet size limits with large data URLs)
  const mode = theme.mode || 'solid';
  vars.push(`--theme-mode: ${mode};`);

  return vars.join('\n  ');
}

/** Shared derived values: static generation and every runtime host use this recipe. */
export function themeDerivedCSS(isDark: boolean): string {
  const vars = [
    '--navigator: var(--background);', '--radius: var(--theme-radius);',
    '--edge-hairline: calc(var(--theme-border-width) / var(--edge-pixel-ratio, 1));',
    '--ring-width: 1px;', '--ring-offset: 0px;', '--spacing: 0.25rem;',
    '--md-bullets: var(--foreground-50);', '--md-counters: var(--foreground-50);',
    '--shadow-minimal-flat: 0 0 0 var(--edge-hairline) color-mix(in srgb, var(--foreground) 6%, transparent);',
    `--shadow-border-opacity: ${isDark ? '0.15' : '0.08'};`,
    `--shadow-blur-opacity: ${isDark ? '0.12' : '0.06'};`,
    `--user-message-bubble-dimmed: ${isDark ? 'color-mix(in srgb, var(--user-message-bubble) 75%, var(--background))' : '#F7F7F7'};`,
    ...Object.entries(defaultSemanticColors(isDark).tokens).map(([name, value]) => `${name}: ${value};`),
  ];
  for (const step of [1.5, 2, 3, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95]) {
    vars.push(`--foreground-${String(step).replace('.', '\\.')}: color-mix(in srgb, var(--foreground) ${step}%, var(--background));`);
  }
  return vars.join('\n  ');
}

/**
 * Background colors for Electron BrowserWindow, which requires hex values.
 * Keep these aligned with the canonical Default palette.
 */
export const BACKGROUND_HEX = {
  light: '#FFFFFF', // Matches DEFAULT_THEME.background
  dark: '#08090A', // Matches DEFAULT_THEME.dark.background
} as const;

/**
 * Get background color hex value for BrowserWindow backgroundColor.
 * Use this in the main process where CSS variables aren't available.
 */
export function getBackgroundColor(isDark: boolean): string {
  return isDark ? BACKGROUND_HEX.dark : BACKGROUND_HEX.light;
}

/**
 * Default theme values (matches current index.css)
 */
export const DEFAULT_THEME: ThemeOverrides = {
  "mode": "solid",
  "background": "#FFFFFF",
  "backgroundElevated": "#FFFFFF",
  "foreground": "#222630",
  "foregroundDimmed": "#626B7B",
  "card": "#FFFFFF",
  "cardForeground": "#222630",
  "popoverForeground": "#222630",
  "secondary": "#F2F3F8",
  "secondaryForeground": "#373D4B",
  "muted": "#F7F8FB",
  "mutedForeground": "#626B7B",
  "border": "#E2E6ED",
  "userMessageBubble": "#F3F3F3",
  "accent": "#7851A9",
  "ring": "#7851A9",
  "info": "#96651D",
  "success": "#287659",
  "destructive": "#B63E4C",
  "paper": "#FFFFFF",
  "input": "#FFFFFF",
  "popover": "#FFFFFF",
  "popoverSolid": "#FFFFFF",
  "depth": "elevated",
  "shadowColor": "#18181B",
  "shadowStrength": 0.1,
  "radius": "6px",
  "borderWidth": "1px",
  "borderStyle": "solid",
  // Default font stacks. `packages/ui/src/styles/typography.css` owns the static
  // declaration; this snapshot must resolve to the same stacks, not repeat it
  // character for character — that file factors the Han families into
  // `--font-cjk` and splices them in, while a theme file has to spell them out
  // because this value is what the engine reports as the resolved typography.
  // The theme test compares the expanded forms, so the two may differ in
  // formatting but never in resolved family order. Themes that omit
  // `fontSans` inherit this stack.
  // The bundled faces ("Inter Variable", "JetBrains Mono Variable" and the
  // Han-capable "Noto Sans SC Variable", all from `@fontsource-variable/*`) are
  // served from the app bundle — no font CDN. See that file for why the system
  // CJK fallbacks are not enough on their own.
  "fontSans": "-apple-system, BlinkMacSystemFont, \"Segoe UI Variable Text\", \"Inter Variable\", \"Segoe UI\", \"Noto Sans SC Variable\", \"PingFang SC\", \"HarmonyOS Sans SC\", \"MiSans\", \"Noto Sans SC\", \"Source Han Sans SC\", \"Microsoft YaHei UI\", \"Microsoft YaHei\", sans-serif",
  "fontSerif": "\"New York\", \"Sitka Text\", \"Songti SC\", \"SimSun\", Georgia, serif",
  "fontMono": "SFMono-Regular, \"Cascadia Mono\", \"JetBrains Mono Variable\", ui-monospace, Consolas, \"Noto Sans SC Variable\", \"Microsoft YaHei UI\", monospace",
  "fontSize": "15px",
  "lineHeight": 1.5,
  "letterSpacing": "0em",
  "iconStrokeWidth": 1.65,
  "iconStrokeLinecap": "round",
  "density": "comfortable",
  "dark": {
    "background": "#08090A",
    "backgroundElevated": "#1B1C20",
    "foreground": "#F5F5F7",
    "foregroundDimmed": "#A5A5AE",
    "card": "#0F1011",
    "cardForeground": "#F5F5F7",
    "popoverForeground": "#F5F5F7",
    "secondary": "#1B1C20",
    "secondaryForeground": "#DCDCE3",
    "muted": "#161719",
    "mutedForeground": "#A5A5AE",
    "border": "#303136",
    "userMessageBubble": "#232429",
    "accent": "#B194DF",
    "ring": "#B194DF",
    "info": "#DFBB7C",
    "success": "#8BC7A9",
    "destructive": "#ECA2AC",
    "paper": "#0F1011",
    "input": "#161719",
    "popover": "#1B1C20",
    "popoverSolid": "#1B1C20",
    "depth": "flat",
    "shadowColor": "#08090A",
    "shadowStrength": 0.22
  }
};

/** Static, fallback and compiled Default use the same measured color policy. */
export function defaultSemanticColors(isDark: boolean) {
  const colors = isDark ? { ...DEFAULT_THEME, ...DEFAULT_THEME.dark } : DEFAULT_THEME;
  return semanticColorsFromHex(colors);
}

/** Shipped palettes use opaque hex. Browser compilation resolves arbitrary CSS first. */
export function semanticColorsFromHex(colors: ThemeColors & SurfaceColors) {
  return deriveThemeSemanticColors({
    foreground: themeHexColor(colors.foreground!), background: themeHexColor(colors.background!),
    surfaces: [colors.background, colors.paper, colors.muted, colors.card, colors.input, colors.popoverSolid, colors.secondary, colors.userMessageBubble].map(value => themeHexColor(value!)),
    colors: Object.fromEntries(THEME_COLOR_POLICY.roles.map(role => [role, themeHexColor(colors[role]!)])) as Record<SemanticRole, readonly number[]>,
  });
}

// ============================================
// Preset Themes
// ============================================

/**
 * Shiki theme configuration for syntax highlighting
 */
export interface ShikiThemeConfig {
  light?: string;
  dark?: string;
}

/**
 * Extended theme file format with metadata
 * Used for preset themes stored as JSON files
 */
export interface ThemeFile extends ThemeOverrides {
  name: string;
  description?: string;
  author?: string;
  license?: string;
  source?: string;
  supportedModes?: ('light' | 'dark')[];
  shikiTheme?: ShikiThemeConfig;
}

/**
 * Preset theme with ID and path
 */
export interface PresetTheme {
  id: string; // filename without .json (e.g., 'dracula')
  path: string; // full path to the user theme file, or builtin:<id>
  theme: ThemeFile; // parsed theme data
  /** Digest includes the selected local image; authoring JSON remains untouched. */
  revision?: string;
  diagnostics?: readonly ThemeDiagnostic[];
}

/** Lightweight metadata returned when listing built-in and user themes. */
export interface ThemeSummary {
  id: string;
  name: string;
  description?: string;
  author?: string;
  supportedModes?: ('light' | 'dark')[];
}

/** Default is the immutable default; its stable selection ID remains `default`. */
export const DEFAULT_THEME_FILE: ThemeFile = {
  "name": "Default",
  "description": "纯白纸面、墨色文字与灰白用户消息，细边线和轻投影建立清晰层次；深色以近黑画布、炭灰面板和紫色强调区分层次。",
  "author": "Phaneris",
  "license": "MIT",
  "supportedModes": [
    "light",
    "dark"
  ],
  "shikiTheme": {
    "light": "github-light",
    "dark": "github-dark"
  },
  ...DEFAULT_THEME,
};

/** Read-only built-ins shared by desktop, standalone hosts and previews. */
export const BUILTIN_THEMES: Readonly<Record<string, ThemeFile>> = {
  default: DEFAULT_THEME_FILE,
};

/** Normalize preferences without reading user files; the loader reports missing or invalid presets. */
export function resolveProductThemeId(value: unknown): string {
  if (typeof value !== 'string' || !USER_THEME_ID_PATTERN.test(value)) return 'default';
  return normalizeBuiltinThemeId(value);
}

/** Twilight was renamed to Default. User filenames retain their original case. */
export function normalizeBuiltinThemeId(id: string): string {
  const lower = id.toLowerCase();
  if (lower === 'twilight') return 'default';
  return Object.hasOwn(BUILTIN_THEMES, lower) ? lower : id;
}

export function isBuiltinThemeId(id: string): boolean {
  return Object.hasOwn(BUILTIN_THEMES, normalizeBuiltinThemeId(id));
}

/** Resolve the actual visual mode supported by a theme. */
export function resolveThemeMode(
  theme: Pick<ThemeFile, 'mode' | 'supportedModes'> | undefined,
  requestedMode: 'light' | 'dark'
): 'light' | 'dark' {
  if (theme?.mode === 'scenic') return 'dark';
  const supportedModes = theme?.supportedModes;
  if (supportedModes?.length === 1) return supportedModes[0]!;
  return requestedMode;
}

/**
 * Default Shiki themes (used when no preset is selected)
 */
export const DEFAULT_SHIKI_THEME: ShikiThemeConfig = {
  light: 'github-light',
  dark: 'github-dark',
};

/**
 * Get Shiki theme name for current mode
 */
export function getShikiTheme(
  shikiConfig: ShikiThemeConfig | undefined,
  isDark: boolean
): string {
  const config = shikiConfig || DEFAULT_SHIKI_THEME;
  return isDark ? config.dark || 'github-dark' : config.light || 'github-light';
}
