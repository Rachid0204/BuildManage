import { createAssemblyHandlers } from './handlers/assemblyHandlers';
import { createCabinetHandlers } from './handlers/cabinetHandlers';
import { createCommunityHandlers } from './handlers/communityHandlers';
import { createFinanceHandlers } from './handlers/financeHandlers';
import { createMaintenanceHandlers } from './handlers/maintenanceHandlers';
import { createPropertyHandlers } from './handlers/propertyHandlers';
import type { CommandHandlerContext, CommandRegistry } from './handlers/types';

export type { CommandHandler, CommandHandlerContext, CommandRegistry } from './handlers/types';

/**
 * Exhaustive typed command registry (`Record<CommandName, CommandHandler>`).
 * Adding a new `CommandName` in `shared/api/commands.ts` without registering a handler
 * here fails TypeScript compilation immediately.
 */
export function createCommandRegistry(ctx: CommandHandlerContext): CommandRegistry {
  return {
    ...createCabinetHandlers(ctx),
    ...createPropertyHandlers(ctx),
    ...createFinanceHandlers(ctx),
    ...createMaintenanceHandlers(ctx),
    ...createCommunityHandlers(ctx),
    ...createAssemblyHandlers(ctx),
  } satisfies CommandRegistry;
}
