import type { CommandName } from '../../../shared/api/commands';
import type { State } from '../../repository';
import type { Actor } from '../errors';

export interface DispatchedExecutionOptions {
  building?: any;
  buildingId?: string;
  changedCredentials?: { kind: 'Resident' | 'Prestataire'; id: string };
}

export type CommandHandler = (
  actor: Actor,
  args: any[],
  operationId: string,
) => Promise<any> | any;

export type CommandRegistry = Record<CommandName, CommandHandler>;

export interface CommandHandlerContext {
  transactionState: State;
  check: (condition: unknown, message: string, status?: number) => asserts condition;
  object: (value: any) => Record<string, unknown>;
  str: (value: any, max?: number) => string;
  pick: (value: any, keys: string[]) => Record<string, unknown>;
  cents: (value: any) => number;
  actorIdentity: (actor: Actor) => string;
  cabinets: () => any[];
  buildings: () => any[];
  manager: (actor: Actor) => void;
  cabinetFor: (actor: Actor, id: string) => any;
  buildingFor: (actor: Actor, id: string, managed?: boolean) => any;
  canWrite: (actor: Actor, building: any) => void;
  appendAudit: (
    state: State,
    actor: Actor,
    operation: string,
    buildingId?: string,
    detail?: any,
  ) => void;
  record: (actor: Actor, key: string, id: any, managed?: boolean) => { item: any; b: any };
  nested: (actor: Actor, key: string, id: string) => { b: any; item: any };
  links: (b: any, apt: any) => void;
  secretFields: string[];
  validateMediaUrl: (url: unknown) => string | undefined;
  validateMediaUrls: (urls: unknown) => string[] | undefined;
  validateAttachments: (actor: Actor, b: any, input: unknown, existing?: unknown) => void;
  cabinetSyndicUids: (b: any) => Set<string>;
  actorDisplayName: (actor: Actor, b?: any) => string;
  residentApartmentLabel: (b: any, residentId: string) => string | undefined;
  maintenanceStatusFr: (status?: string, completionPending?: boolean) => string;
  notice: (
    residentId: string,
    b: any,
    title: string,
    message: string,
    type: string,
    link?: string,
  ) => void;
  notifyCabinetSyndics: (
    b: any,
    title: string,
    message: string,
    type: string,
    link?: string,
  ) => void;
  assertPeriod: (b: any, date: any) => void;
  emailAvailable: (email: string, field?: 'residentId' | 'prestataireId', id?: string) => boolean;
  disableAccount: (id: string, field: 'residentId' | 'prestataireId') => void;
  dispatch: (
    actor: Actor,
    operation: string,
    args: any[],
    scope?: { cabinetId?: string; buildingId?: string },
  ) => Promise<any>;
  executeDispatched: (
    actor: Actor,
    operation: CommandName,
    args: any[],
    operationId: string,
    opts?: DispatchedExecutionOptions,
  ) => Promise<any>;
  buildingCommands: {
    createCabinet: (actor: Actor, raw: any) => Promise<any> | any;
    archiveCabinet: (actor: Actor, id: any) => Promise<any> | any;
    restoreCabinet: (actor: Actor, id: any) => Promise<any> | any;
    subscriptionPayment: (actor: Actor, raw: any) => Promise<any> | any;
    voidSubscriptionPayment: (actor: Actor, id: any, reason: any) => Promise<any> | any;
    submitSubscriptionBankTransfer: (actor: Actor, raw: any) => Promise<any> | any;
    reviewSubscriptionBankTransfer: (actor: Actor, raw: any) => Promise<any> | any;
    restoreArchived: (actor: Actor, args: any[]) => Promise<any> | any;
    archiveBuilding: (actor: Actor, b: any) => Promise<any> | any;
  };
  financeCommands: {
    financialOperation: (
      actor: Actor,
      operation: string,
      args: any[],
      b: any,
      operationId: string,
    ) => Promise<any> | any;
  };
  assemblyCommands: {
    meetingOperation: (actor: Actor, operation: string, args: any[]) => Promise<any> | any;
  };
}
