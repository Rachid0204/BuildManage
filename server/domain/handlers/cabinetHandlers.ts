import { PLANS, subscriptionCanWrite } from '../../../utils/subscriptionPolicy';
import { SyndicSchema } from '../../../utils/validation';
import { resolvePlatformBillingConfig } from '../../paypalBilling';
import type { CommandHandlerContext, CommandRegistry } from './types';

export type CabinetCommandKeys =
  | 'adminCreateCabinet'
  | 'adminArchiveCabinet'
  | 'adminRestoreCabinet'
  | 'recordSubscriptionPayment'
  | 'voidSubscriptionPayment'
  | 'submitSubscriptionBankTransfer'
  | 'reviewSubscriptionBankTransfer'
  | 'saveSyndic'
  | 'restoreArchived';

export function createCabinetHandlers(
  ctx: CommandHandlerContext,
): Pick<CommandRegistry, CabinetCommandKeys> {
  const check: CommandHandlerContext['check'] = ctx.check;
  const {
    transactionState,
    object,
    str,
    manager,
    cabinetFor,
    appendAudit,
    buildingCommands,
  } = ctx;

  return {
    adminCreateCabinet: (actor, args) => buildingCommands.createCabinet(actor, args[0]),
    adminArchiveCabinet: (actor, args) => buildingCommands.archiveCabinet(actor, args[0]),
    adminRestoreCabinet: (actor, args) => buildingCommands.restoreCabinet(actor, args[0]),
    recordSubscriptionPayment: (actor, args) =>
      buildingCommands.subscriptionPayment(actor, args[0]),
    voidSubscriptionPayment: (actor, args) =>
      buildingCommands.voidSubscriptionPayment(actor, args[0], args[1]),
    submitSubscriptionBankTransfer: (actor, args) =>
      buildingCommands.submitSubscriptionBankTransfer(actor, args[0]),
    reviewSubscriptionBankTransfer: (actor, args) =>
      buildingCommands.reviewSubscriptionBankTransfer(actor, args[0]),
    restoreArchived: (actor, args) => buildingCommands.restoreArchived(actor, args),
    saveSyndic: (actor, args) => {
    manager(actor);
    const input = object(args[0]),
      s = cabinetFor(actor, str(input.id));
    check(!s.archivedAt, "Cabinet archivé.", 409);
    const graceDays =
      resolvePlatformBillingConfig(transactionState).publicConfig
        .commercialPolicy?.gracePeriodDays ?? 0;
    const inputKeys = Object.keys(input);
    const isFiscalBillingOnlyUpdate =
      actor.role === "syndic" &&
      inputKeys.length > 1 &&
      inputKeys.every((k) =>
        ["id", "ice", "rc", "taxId", "address", "city"].includes(k),
      );
    check(
      actor.role === "admin" ||
        isFiscalBillingOnlyUpdate ||
        subscriptionCanWrite(s, graceDays),
      "Abonnement expiré : consultation et export disponibles.",
      402,
    );
    const data = SyndicSchema.partial().parse(input);
    if (data.rib && data.rib.trim() !== "")
      check(/^\d{24}$/.test(data.rib.replace(/\s/g, "")), "RIB invalide.", 400);
    if (data.ice && data.ice.trim() !== "") {
      const normalizedIce = data.ice.replace(/\s/g, "");
      check(
        /^\d{15}$/.test(normalizedIce),
        "ICE invalide (15 chiffres requis).",
        400,
      );
      data.ice = normalizedIce;
    }
    if (actor.role === "admin") {
      if (input.subscriptionPlan)
        check(
          String(input.subscriptionPlan) in PLANS,
          "Forfait invalide.",
          400,
        );
      if (input.subscriptionStatus)
        check(
          ["active", "trialing", "expired", "cancelled"].includes(
            String(input.subscriptionStatus),
          ),
          "Statut invalide.",
          400,
        );
      if ("subscriptionExpiry" in input) {
        const rawExpiry = String(input.subscriptionExpiry || "").trim();
        const parsedExpiry = Date.parse(rawExpiry);
        check(
          Boolean(rawExpiry) && Number.isFinite(parsedExpiry),
          "Date d’expiration invalide.",
          400,
        );
        s.subscriptionExpiry = /^\d{4}-\d{2}-\d{2}$/.test(rawExpiry)
          ? `${rawExpiry}T23:59:59.999Z`
          : new Date(parsedExpiry).toISOString();
      }
      for (const k of ["subscriptionPlan", "subscriptionStatus"])
        if (k in input) s[k] = input[k];
    } else
      for (const k of [
        "subscriptionPlan",
        "subscriptionStatus",
        "subscriptionExpiry",
        "createdBy",
      ])
        if (k in input) check(input[k] === s[k], "Champ protégé.");
    Object.assign(s, data, { id: s.id });
    appendAudit(transactionState, actor, "saveSyndic");
    return s;
    },
  };
}
