import type { CommandHandlerContext, CommandRegistry } from './types';

export type AssemblyCommandKeys =
  | 'createAssembleeGenerale'
  | 'saveAssembleeGenerale'
  | 'toggleAGVoting'
  | 'recordAGVote'
  | 'recordAGShowOfHands'
  | 'updateAGAttendee'
  | 'generateChargesFromAGResolution';

export function createAssemblyHandlers(
  ctx: CommandHandlerContext,
): Pick<CommandRegistry, AssemblyCommandKeys> {
  const run = (op: AssemblyCommandKeys) => (actor: any, args: any[]) =>
    ctx.assemblyCommands.meetingOperation(actor, op, args);

  return {
    createAssembleeGenerale: run('createAssembleeGenerale'),
    saveAssembleeGenerale: run('saveAssembleeGenerale'),
    toggleAGVoting: run('toggleAGVoting'),
    recordAGVote: run('recordAGVote'),
    recordAGShowOfHands: run('recordAGShowOfHands'),
    updateAGAttendee: run('updateAGAttendee'),
    generateChargesFromAGResolution: run('generateChargesFromAGResolution'),
  };
}
