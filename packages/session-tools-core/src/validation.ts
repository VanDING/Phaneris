/**
 * Session Tools Core - Validation Utilities
 *
 * Shared validation logic for session-scoped tools.
 * Provides portable validation that works in both Claude and Codex contexts.
 */

import { RESOURCE_SLUG_PATTERN, suggestResourceSlug } from './resource-slug.ts';
import type { ValidationResult, ValidationIssue } from './types.ts';

// ============================================================
// Validation Result Helpers
// ============================================================

/**
 * Create an empty valid result
 */
export function validResult(): ValidationResult {
  return { valid: true, errors: [], warnings: [] };
}

/**
 * Create an invalid result with a single error
 */
export function invalidResult(path: string, message: string, suggestion?: string): ValidationResult {
  return {
    valid: false,
    errors: [{ path, message, suggestion }],
    warnings: [],
  };
}

// ============================================================
// Validation Result Formatting
// ============================================================

/**
 * Format validation result as human-readable text for tool responses.
 * This is the simplified version used by session tools.
 */
export function formatValidationResult(result: ValidationResult): string {
  const lines: string[] = [];

  if (result.valid) {
    lines.push('✓ Validation passed');
  } else {
    lines.push('✗ Validation failed');
  }

  if (result.errors.length > 0) {
    lines.push('\nErrors:');
    for (const error of result.errors) {
      lines.push(`  - ${error.path}: ${error.message}`);
      if (error.suggestion) {
        lines.push(`    → ${error.suggestion}`);
      }
    }
  }

  if (result.warnings.length > 0) {
    lines.push('\nWarnings:');
    for (const warning of result.warnings) {
      lines.push(`  - ${warning.path}: ${warning.message}`);
    }
  }

  return lines.join('\n');
}

// ============================================================
// Slug Validation
// ============================================================

/**
 * Validate a slug format
 */
export function validateSlug(slug: string): ValidationResult {
  if (!RESOURCE_SLUG_PATTERN.test(slug)) {
    const suggestedSlug = suggestResourceSlug(slug);
    return invalidResult(
      'slug',
      'Slug must be lowercase alphanumeric with hyphens',
      `Suggested: '${suggestedSlug}'`
    );
  }

  return validResult();
}

// ============================================================
// Mermaid Validation (Basic Syntax Check)
// ============================================================

/**
 * Valid mermaid diagram types
 */
export const MERMAID_DIAGRAM_TYPES = [
  'graph', 'flowchart', 'sequenceDiagram', 'classDiagram',
  'stateDiagram', 'erDiagram', 'gantt', 'pie', 'mindmap',
  'timeline', 'gitGraph', 'C4Context', 'sankey', 'xychart', 'xychart-beta',
] as const;

/** Remove Mermaid YAML frontmatter (`--- ... ---`) from the start of a diagram. */
export function stripMermaidFrontmatter(code: string): string {
  const withoutBom = code.replace(/^\uFEFF/, '');
  const leadingWhitespaceMatch = withoutBom.match(/^\s*/);
  const leadingWhitespace = leadingWhitespaceMatch?.[0] ?? '';
  const candidate = withoutBom.slice(leadingWhitespace.length);
  const lines = candidate.split(/\r?\n/);

  if (lines[0]?.trim() !== '---') return code;

  const endIndex = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (endIndex === -1) return code;

  return lines.slice(endIndex + 1).join('\n').trimStart();
}

/**
 * Normalize Mermaid before validation/rendering through native tooling.
 *
 * Frontmatter is metadata, not diagram syntax. Leading Mermaid comments/directives
 * are also skipped so diagram-type detection matches the renderer pipeline for
 * charts such as `xychart-beta`.
 */
export function normalizeMermaidSource(code: string): string {
  const lines = stripMermaidFrontmatter(code).split(/\r?\n/);
  while (lines.length > 0) {
    const first = lines[0]?.trim() ?? '';
    if (first.length === 0 || first.startsWith('%%')) {
      lines.shift();
      continue;
    }
    break;
  }
  return lines.join('\n').trimStart();
}

function getFirstMermaidDiagramLine(code: string): string {
  return normalizeMermaidSource(code).split(/\r?\n/)[0]?.trim() ?? '';
}

/**
 * Basic mermaid syntax validation (no rendering).
 * Checks for common syntax errors without requiring a browser.
 */
export function validateMermaidSyntax(code: string): ValidationResult {
  const normalizedCode = normalizeMermaidSource(code);
  const firstLine = getFirstMermaidDiagramLine(code);

  // Check diagram type declaration
  const hasValidType = MERMAID_DIAGRAM_TYPES.some(type =>
    firstLine.startsWith(type) || firstLine.startsWith(`${type}-v2`)
  );

  if (!hasValidType) {
    return invalidResult(
      'diagram',
      `Unknown diagram type. First line should start with one of: ${MERMAID_DIAGRAM_TYPES.join(', ')}`,
      'Check the diagram type declaration'
    );
  }

  // Check for unbalanced brackets
  const brackets = { '[': 0, '{': 0, '(': 0 };
  for (const char of normalizedCode) {
    if (char === '[') brackets['[']++;
    if (char === ']') brackets['[']--;
    if (char === '{') brackets['{']++;
    if (char === '}') brackets['{']--;
    if (char === '(') brackets['(']++;
    if (char === ')') brackets['(']--;
  }

  const unbalanced = Object.entries(brackets).filter(([, count]) => count !== 0);
  if (unbalanced.length > 0) {
    const issues = unbalanced.map(([b, c]) =>
      `${b}: ${c > 0 ? 'missing closing' : 'extra closing'}`
    ).join(', ');

    return invalidResult(
      'syntax',
      `Unbalanced brackets: ${issues}`,
      'Check bracket matching in the diagram'
    );
  }

  return validResult();
}
