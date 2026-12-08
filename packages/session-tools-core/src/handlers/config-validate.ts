import type { SessionToolContext } from '../context.ts';
import type { ToolResult } from '../types.ts';
import { errorResponse, successResponse } from '../response.ts';
import { validateSlug, formatValidationResult } from '../validation.ts';

export interface ConfigValidateArgs {
  target: 'config' | 'sources' | 'statuses' | 'preferences' | 'permissions' | 'automations' | 'tool-icons' | 'plugins' | 'all';
  sourceSlug?: string;
}

export async function handleConfigValidate(
  ctx: SessionToolContext,
  args: ConfigValidateArgs
): Promise<ToolResult> {
  const { target, sourceSlug } = args;
  // Audit H-13: sourceSlug is used in join() below — reject traversal.
  if (sourceSlug) {
    const slugResult = validateSlug(sourceSlug);
    if (!slugResult.valid) {
      return errorResponse(`Invalid source slug '${sourceSlug}': ${formatValidationResult(slugResult)}`);
    }
  }

  // The host owns configuration validation for every tool backend.
  if (ctx.validators) {
    try {
      let result;

      switch (target) {
        case 'config':
          result = ctx.validators.validateConfig();
          break;
        case 'sources':
          if (sourceSlug) {
            result = ctx.validators.validateSource(ctx.workspacePath, sourceSlug);
          } else {
            result = ctx.validators.validateAllSources(ctx.workspacePath);
          }
          break;
        case 'statuses':
          result = ctx.validators.validateStatuses(ctx.workspacePath);
          break;
        case 'preferences':
          result = ctx.validators.validatePreferences();
          break;
        case 'permissions':
          result = ctx.validators.validatePermissions(ctx.workspacePath, sourceSlug);
          break;
        case 'automations':
          result = ctx.validators.validateAutomations(ctx.workspacePath);
          break;
        case 'tool-icons':
          result = ctx.validators.validateToolIcons();
          break;
        case 'plugins':
          result = ctx.validators.validatePlugins(ctx.workspacePath);
          break;
        case 'all':
          result = ctx.validators.validateAll(ctx.workspacePath);
          break;
      }

      return successResponse(formatValidationResult(result!));
    } catch (error) {
      return errorResponse(
        `Config validation failed: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  }
  return errorResponse('Configuration validation is unavailable on this host.');
}
