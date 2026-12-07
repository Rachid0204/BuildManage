import { z } from 'zod';
import type { CommandHandlerContext, CommandRegistry } from './types';

export type CommunityCommandKeys =
  | 'addAnnouncement'
  | 'updateAnnouncement'
  | 'deleteAnnouncement'
  | 'markNotificationAsRead'
  | 'markAllNotificationsAsRead'
  | 'sendChatMessage'
  | 'toggleChatMessageLike'
  | 'deleteChatMessage'
  | 'addMarketplaceItem'
  | 'updateMarketplaceItemStatus'
  | 'deleteMarketplaceItem';

const ALLOWED_PUBLIC_CHAT_CHANNELS = [
  'general',
  'syndic',
  'help',
  'marketplace',
] as const;

const MARKETPLACE_CATEGORY_MAP: Record<string, string> = {
  mobilier: 'mobilier',
  furniture: 'mobilier',
  electromenager: 'electromenager',
  electronics: 'electromenager',
  appliances: 'electromenager',
  parking: 'parking',
  services: 'services',
  service: 'services',
  enfants: 'enfants',
  kids: 'enfants',
  don_gratuit: 'don_gratuit',
  free: 'don_gratuit',
  bricolage: 'autre',
  autre: 'autre',
  other: 'autre',
};

const MARKETPLACE_CONDITION_MAP: Record<string, string> = {
  neuf: 'neuf',
  new: 'neuf',
  tres_bon_etat: 'tres_bon_etat',
  like_new: 'tres_bon_etat',
  bon_etat: 'bon_etat',
  good: 'bon_etat',
  a_depanner: 'a_depanner',
  fair: 'a_depanner',
};

export function createCommunityHandlers(
  ctx: CommandHandlerContext,
): Pick<CommandRegistry, CommunityCommandKeys> {
  const check: CommandHandlerContext['check'] = ctx.check;
  const {
    transactionState,
    object,
    str,
    cents,
    actorIdentity,
    cabinets,
    buildingFor,
    canWrite,
    record,
    validateAttachments,
    validateMediaUrl,
    validateMediaUrls,
    cabinetSyndicUids,
    actorDisplayName,
    residentApartmentLabel,
    appendAudit,
    executeDispatched,
  } = ctx;

  return {
    addAnnouncement: (actor, args, operationId) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      const allowedAnnCat = ["general", "travaux", "coupure_eau_elec", "ag", "securite"] as const;
      const cat = allowedAnnCat.includes(args[1]?.category) ? args[1].category : undefined;
      args[1] = {
        title: str(args[1]?.title, 200),
        content: str(args[1]?.content, 10000),
        priority: args[1]?.priority === "urgent" ? "urgent" : "normal",
        ...(cat ? { category: cat } : {}),
        date: new Date().toISOString(),
      };
      return executeDispatched(actor, 'addAnnouncement', args, operationId, {
        building: b,
        buildingId,
      });
    },

    updateAnnouncement: (actor, args) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      const annId = str(args[1], 120);
      b.announcements = b.announcements || [];
      const idx = b.announcements.findIndex((a: any) => a.id === annId);
      check(idx >= 0, 'Annonce introuvable.', 404);
      const allowedAnnCat = ['general', 'travaux', 'coupure_eau_elec', 'ag', 'securite'] as const;
      const updates = object(args[2]);
      const cat = allowedAnnCat.includes(updates.category as any)
        ? updates.category
        : b.announcements[idx].category;
      const updatedAnn = {
        ...b.announcements[idx],
        title: str(updates.title, 200),
        content: str(updates.content, 10000),
        priority: updates.priority === 'urgent' ? 'urgent' : 'normal',
        ...(cat ? { category: cat } : {}),
      };
      b.announcements[idx] = updatedAnn;
      appendAudit(transactionState, actor, 'updateAnnouncement', b.id, { announcementId: annId });
      return updatedAnn;
    },

    deleteAnnouncement: (actor, args) => {
      const buildingId = str(args[0]);
      const b = buildingFor(actor, buildingId);
      canWrite(actor, b);
      const annId = str(args[1], 120);
      b.announcements = b.announcements || [];
      const idx = b.announcements.findIndex((a: any) => a.id === annId);
      check(idx >= 0, 'Annonce introuvable.', 404);
      b.announcements.splice(idx, 1);
      appendAudit(transactionState, actor, 'deleteAnnouncement', b.id, { announcementId: annId });
      return true;
    },

    markNotificationAsRead: (actor, args) => {
    const notifId = str(args[0]);
    const notif = (transactionState.syndik_prod_notifications_v1 || []).find(
      (n: any) => n.id === notifId,
    );
    check(notif, "Notification introuvable.", 404);
    if (notif.userId === "all") {
      check(notif.buildingId, "Notification non liée.");
      buildingFor(actor, notif.buildingId, false);
      const readBy: string[] = Array.isArray(notif.readBy) ? notif.readBy : [];
      if (!readBy.includes(actor.uid)) readBy.push(actor.uid);
      notif.readBy = readBy;
      appendAudit(transactionState, actor, "markNotificationAsRead", notif.buildingId, {
        notificationId: notif.id,
      });
      return true;
    }
    check(notif.userId === actor.uid, "Notification non liée.");
    notif.read = true;
    appendAudit(transactionState, actor, "markNotificationAsRead", notif.buildingId, {
      notificationId: notif.id,
    });
    return true;
    },

    markAllNotificationsAsRead: (actor) => {
    let updated = 0;
    const accessibleBuildings = new Set<string>();
    for (const s of cabinets()) {
      for (const bld of s.buildings || []) {
        try {
          buildingFor(actor, bld.id, false);
          accessibleBuildings.add(bld.id);
        } catch {
          // Not accessible to caller
        }
      }
    }
    for (const n of transactionState.syndik_prod_notifications_v1 || []) {
      if (n.userId === actor.uid) {
        if (!n.read) {
          n.read = true;
          updated++;
        }
      } else if (n.userId === "all" && n.buildingId && accessibleBuildings.has(n.buildingId)) {
        const readBy: string[] = Array.isArray(n.readBy) ? n.readBy : [];
        if (!readBy.includes(actor.uid)) {
          readBy.push(actor.uid);
          n.readBy = readBy;
          updated++;
        }
      }
    }
    appendAudit(transactionState, actor, "markAllNotificationsAsRead", undefined, { updated });
    return { updated };
    },

    sendChatMessage: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const m = object(args[0]);
    b = buildingFor(actor, str(m.buildingId), false);
    buildingId = b.id;
    canWrite(actor, b);
    check(actor.role !== "provider", "Rôle interdit.");
    validateAttachments(actor, b, m);
    const id = actorIdentity(actor);
    const syndicUids = cabinetSyndicUids(b);
    const isManager = ["admin", "syndic"].includes(actor.role);
    const peer = typeof m.recipientId === "string" && m.recipientId.trim() ? m.recipientId.trim() : undefined;
    const peerIsSyndic = Boolean(peer && (peer === b.syndicId || syndicUids.has(peer)));
    const peerIsResident = Boolean(
      peer && b.residents.some((r: any) => r.id === peer && !r.archivedAt),
    );
    check(!peer || peerIsSyndic || peerIsResident, "Destinataire non lié.");
    check(
      !peer || (peer !== id && !(isManager && peerIsSyndic)),
      "Vous ne pouvez pas vous envoyer un message à vous-même.",
      400,
    );
    const attachmentUrl = validateMediaUrl(m.attachmentUrl);
    const attachmentName =
      typeof m.attachmentName === "string" && m.attachmentName.trim()
        ? m.attachmentName.trim().slice(0, 200)
        : undefined;
    const badge =
      typeof m.badge === "string" && m.badge.trim()
        ? m.badge.trim().slice(0, 40)
        : undefined;
    let channelId = str(m.channelId, 200).trim();
    if (b.disableCommunityChat && !isManager && channelId !== "syndic" && !peerIsSyndic) {
      check(
        false,
        "La messagerie de voisinage est désactivée par le syndic pour cet immeuble.",
        409,
      );
    }
    let marketplaceMeta: Record<string, any> = {};
    if (m.marketplaceItemId) {
      const item = (transactionState.syndik_prod_marketplace_v1 || []).find(
        (x: any) => x.id === m.marketplaceItemId && x.buildingId === b.id,
      );
      check(item, "Annonce introuvable.", 404);
      check(
        item.status !== "sold",
        "Cette annonce est déjà vendue : impossible d'envoyer un message.",
        409,
      );
      const itemOwnerIsSyndic =
        item.residentId === b.syndicId || syndicUids.has(item.residentId);
      const senderIsOwner =
        item.residentId === id || (isManager && itemOwnerIsSyndic);
      const peerIsOwner =
        Boolean(peer) &&
        (item.residentId === peer || (peerIsSyndic && itemOwnerIsSyndic));
      check(
        Boolean(peer) && (senderIsOwner || peerIsOwner),
        "Conversation non liée.",
      );
      const canonicalSelf = isManager ? b.syndicId : id;
      const canonicalPeer = peerIsSyndic ? b.syndicId : peer!;
      channelId = `market-${item.id}:${[canonicalSelf, canonicalPeer].sort().join(":")}`;
      marketplaceMeta = {
        marketplaceItemId: item.id,
        marketplaceItemTitle: item.title,
        marketplaceItemPrice: item.price,
        ...(item.imageUrl || item.images?.[0]
          ? { marketplaceItemImage: item.imageUrl || item.images[0] }
          : {}),
      };
    } else {
      check(!channelId.startsWith("market-"), "Conversation non liée.");
      const allowedChannels = peer
        ? [...ALLOWED_PUBLIC_CHAT_CHANNELS, "private"]
        : [...ALLOWED_PUBLIC_CHAT_CHANNELS];
      check(
        allowedChannels.includes(channelId as any),
        "Canal de discussion invalide.",
        400,
      );
    }
    const senderApt =
      actor.role === "resident" ? residentApartmentLabel(b, id) : undefined;
    const recipientName = peer
      ? peerIsSyndic
        ? cabinets().find((s: any) => s.id === b.syndicId)?.name || "Syndic"
        : b.residents.find((r: any) => r.id === peer)?.name
      : undefined;
    args[0] = {
      ...(peer ? { recipientId: peerIsSyndic ? b.syndicId : peer } : {}),
      ...(recipientName ? { recipientName } : {}),
      ...marketplaceMeta,
      ...(attachmentUrl ? { attachmentUrl } : {}),
      ...(attachmentName ? { attachmentName } : {}),
      ...(badge ? { badge } : {}),
      ...(senderApt ? { senderApartment: senderApt, apartmentNumber: senderApt } : {}),
      buildingId: b.id,
      channelId,
      content: z.string().trim().min(1).max(3000).parse(m.content),
      senderId: id,
      senderName: actorDisplayName(actor, b),
      senderRole: actor.role === "admin" ? "syndic" : actor.role,
    };
      return executeDispatched(actor, 'sendChatMessage', args, operationId, {
        building: b,
        buildingId,
      });
    },

    toggleChatMessageLike: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    check(actor.role !== "provider", "Rôle interdit.");
    const row = record(actor, "syndik_prod_chat_v1", str(args[0]), false);
    b = row.b;
    buildingId = b.id;
    const id = actorIdentity(actor);
    const syndicUids = cabinetSyndicUids(b);
    const isManagerParticipant =
      ["admin", "syndic"].includes(actor.role) &&
      [row.item.senderId, row.item.recipientId].some(
        (p) => p === b.syndicId || syndicUids.has(p),
      );
    check(
      !row.item.recipientId ||
        [row.item.senderId, row.item.recipientId].includes(id) ||
        isManagerParticipant,
      "Conversation privée.",
    );
    args[1] = id;
      return executeDispatched(actor, 'toggleChatMessageLike', args, operationId, {
        building: b,
        buildingId,
      });
    },

    deleteChatMessage: (actor, args) => {
      let b: any;
      let buildingId: string | undefined;
    check(actor.role !== "provider", "Rôle interdit.");
    const row = record(actor, "syndik_prod_chat_v1", str(args[0]), false);
    b = row.b;
    buildingId = b.id;
    const id = actorIdentity(actor);
    const isManager = ["admin", "syndic"].includes(actor.role);
    check(
      isManager || row.item.senderId === id,
      "Suppression réservée à l'auteur ou au syndic.",
    );
    transactionState.syndik_prod_chat_v1 = (
      transactionState.syndik_prod_chat_v1 || []
    ).filter((m: any) => m.id !== row.item.id);
    appendAudit(transactionState, actor, "deleteChatMessage", b.id, {
      messageId: row.item.id,
    });
    return true;
    },

    addMarketplaceItem: (actor, args, operationId) => {
      let b: any;
      let buildingId: string | undefined;
    const input = object(args[0]);
    b = buildingFor(actor, str(input.buildingId), false);
    buildingId = b.id;
    canWrite(actor, b);
    check(actor.role !== "provider", "Rôle interdit.");
    validateAttachments(actor, b, input);
    const id = actorIdentity(actor);
    const rawCat =
      input.category !== undefined && String(input.category).trim() !== ""
        ? String(input.category).trim().toLowerCase()
        : "autre";
    const category = MARKETPLACE_CATEGORY_MAP[rawCat];
    check(Boolean(category), "Catégorie d'annonce invalide.", 400);
    const rawType =
      input.type !== undefined && String(input.type).trim() !== ""
        ? String(input.type).trim().toLowerCase()
        : input.isFree
          ? "free"
          : "sale";
    const type = z.enum(["sale", "free", "service"]).parse(rawType);
    const rawCond =
      input.condition !== undefined && String(input.condition).trim() !== ""
        ? String(input.condition).trim().toLowerCase()
        : "bon_etat";
    const condition = MARKETPLACE_CONDITION_MAP[rawCond];
    check(Boolean(condition), "État d'objet invalide.", 400);
    const isFree = type === "free" || Boolean(input.isFree);
    const numericPrice = isFree ? 0 : cents(input.price) / 100;
    check(numericPrice >= 0, "Prix invalide.", 400);
    const imageUrl = validateMediaUrl(input.imageUrl);
    const images = validateMediaUrls(input.images);
    const sellerDisplay = actorDisplayName(actor, b);
    const aptLabel =
      actor.role === "resident"
        ? residentApartmentLabel(b, id) || ""
        : "Bureau Syndic";
    args[0] = {
      category,
      type,
      condition,
      isFree,
      ...(imageUrl ? { imageUrl } : {}),
      ...(images ? { images } : {}),
      ...(typeof input.phone === "string" && input.phone.trim()
        ? { phone: input.phone.trim().slice(0, 40) }
        : {}),
      ...(typeof input.whatsapp === "string" && input.whatsapp.trim()
        ? { whatsapp: input.whatsapp.trim().slice(0, 40) }
        : {}),
      title: z.string().trim().min(2).max(200).parse(input.title),
      description: z.string().trim().min(1).max(5000).parse(input.description),
      price: numericPrice,
      buildingId: b.id,
      residentId: id,
      sellerId: id,
      residentName: sellerDisplay,
      sellerName: sellerDisplay,
      apartmentNumber: aptLabel,
      status: "available",
    };
      return executeDispatched(actor, 'addMarketplaceItem', args, operationId, {
        building: b,
        buildingId,
      });
    },

    updateMarketplaceItemStatus: (actor, args, operationId) => {
      const row = record(actor, 'syndik_prod_marketplace_v1', str(args[0]), false);
      check(
        ['admin', 'syndic'].includes(actor.role) || row.item.residentId === actorIdentity(actor),
        'Annonce non liée.',
      );
      check(['available', 'reserved', 'sold'].includes(args[1]), 'Statut invalide.', 400);
      return executeDispatched(actor, 'updateMarketplaceItemStatus', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },

    deleteMarketplaceItem: (actor, args, operationId) => {
      const row = record(actor, 'syndik_prod_marketplace_v1', str(args[0]), false);
      check(
        ['admin', 'syndic'].includes(actor.role) || row.item.residentId === actorIdentity(actor),
        'Annonce non liée.',
      );
      return executeDispatched(actor, 'deleteMarketplaceItem', args, operationId, {
        building: row.b,
        buildingId: row.b.id,
      });
    },
  };
}
