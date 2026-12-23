// The inquiries service as the app calls it: same method names as the PG `inquiriesService`, so an entry point only changes its import path.
// The global db, the signed-in actor and every effect the D1 twin takes (phone country, zones, system owner, Meta CRM events, audit, the
// order path for convert) are bound here once.
import { AuthError } from "@foundry/commons";
import type { Condition } from "@foundry/commons/model/condition";
import type { PageRequest } from "@foundry/commons/util/pagination";
import type { SortState } from "@foundry/design-system/list-sort";
import type { SQL } from "drizzle-orm";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { assertServiceableD1, geocodeAddress } from "@/lib/catalog/serviceable.d1";
import { zoneEnvD1 } from "@/lib/orders/create-order.wiring.d1";
import { recordAuditD1 } from "@/lib/identity/audit.d1";
import * as inq from "@/lib/inquiries/inquiries.service.d1";
import { resolveZoneId } from "@/lib/inquiries/inquiry-core.d1";
import { sendMetaEventD1 } from "@/lib/meta/capi.d1";
import { crmLeadCreatedArgs, crmLeadStatusArgs, crmQualifiedLeadArgs } from "@/lib/meta/crm-lead.pure";
import { assertOnePerson } from "@/lib/orders/one-person";
import { getDefaultCountrySettingD1 } from "@/lib/settings/settings.d1";
import { assertReassignAllowed } from "@/lib/staff/reassign.d1";
import { createOrder } from "./create-order.d1";

/** A signed-in staff member: their id and the clients they may see. Throws when signed out. */
async function staff(): Promise<inq.InquiryActor> {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  return { id: session.user.id, visible: await resolveSessionVisibleOrgIds(session) };
}

/**
 * Lead intake (website forms, Meta, imports) runs with or without a session. Staff keep their own clients; anyone else files into the whole
 * table, as the PG service did, since a public form has no clients of its own to be limited to.
 */
async function intake(): Promise<inq.InquiryActor> {
  const session = await getSession().catch(() => null);
  if (!session?.user) return { id: null, visible: "all" };
  const visible = await resolveSessionVisibleOrgIds(session);
  return { id: session.user.id, visible: Array.isArray(visible) && visible.length === 0 ? "all" : visible };
}

const audit = (actorId: string | null): inq.InquiryEffects["audit"] => (e) => recordAuditD1(db, { ...e, createdBy: actorId });

async function effects(actor: inq.InquiryActor): Promise<inq.InquiryEffects> {
  return {
    country: (await getDefaultCountrySettingD1(db)) ?? "CA",
    zoneFor: (postalCode) => resolveZoneId(db, postalCode, { env: zoneEnvD1(db, geocodeAddress) }),
    systemUserId: async () => (await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.isSystem, true)).limit(1))[0]?.id ?? null,
    meta: {
      created: (i) => { const a = crmLeadCreatedArgs(i); if (a) sendMetaEventD1(a, "tiffingrab"); },
      status: (i, to) => { const a = crmLeadStatusArgs(i, to); if (a) sendMetaEventD1(a, "tiffingrab"); },
      qualified: (i) => { const a = crmQualifiedLeadArgs(i); if (a) sendMetaEventD1(a, "tiffingrab"); },
    },
    audit: audit(actor.id),
  };
}

const reassignFx = (actor: inq.InquiryActor) => ({ audit: audit(actor.id), assertReassign: async () => assertReassignAllowed(await can({ member: ["update"] })) });

type Queue = NonNullable<Parameters<typeof inq.listContacts>[3]>;

export const inquiriesService = {
  findOpenMatch: async (phone: string | null, email?: string | null, excludeId?: string, whatsappPhone?: string | null) => inq.findOpenMatch(db, phone, email, excludeId, whatsappPhone),
  read: async (id: string) => inq.readInquiry(db, await staff(), id),

  createOrFold: async (values: Record<string, unknown>, opts: { createdAt?: number; details?: Record<string, unknown> } = {}) => {
    const actor = await intake();
    return inq.createOrFold(db, actor, values, opts, await effects(actor));
  },
  create: async (values: Record<string, unknown>) => {
    const actor = await staff();
    return inq.create(db, actor, values, await effects(actor));
  },
  setMetaLeadId: async (id: string, raw: string | null) => {
    const actor = await intake();
    return inq.setMetaLeadId(db, actor, id, raw, await effects(actor));
  },
  updateContact: async (id: string, input: Parameters<typeof inq.updateContact>[3]) => {
    const actor = await staff();
    return inq.updateContact(db, actor, id, input, await effects(actor));
  },
  addNote: async (id: string, note: string, nextFollowUpAt?: number) => {
    const actor = await staff();
    return inq.addNote(db, actor, id, note, nextFollowUpAt, { audit: audit(actor.id) });
  },
  logActivity: async (id: string, input: Parameters<typeof inq.logActivity>[3]) => {
    const actor = await staff();
    return inq.logActivity(db, actor, id, input, { audit: audit(actor.id) });
  },
  clearFollowUp: async (id: string) => {
    const actor = await staff();
    return inq.clearFollowUp(db, actor, id, { audit: audit(actor.id) });
  },
  setStatus: async (id: string, input: Parameters<typeof inq.setStatus>[3]) => {
    const actor = await staff();
    const fx = await effects(actor);
    return inq.setStatus(db, actor, id, input, { meta: fx.meta, audit: fx.audit });
  },
  markLost: async (id: string, reason: Parameters<typeof inq.markLost>[3], note?: string) => {
    const actor = await staff();
    const fx = await effects(actor);
    return inq.markLost(db, actor, id, reason, note, { meta: fx.meta, audit: fx.audit });
  },
  changeStage: async (id: string, toStage: inq.InquiryStage) => {
    const actor = await staff();
    const fx = await effects(actor);
    return inq.changeStage(db, actor, id, toStage, { meta: fx.meta, audit: fx.audit });
  },
  reassign: async (id: string, ownerId: string) => {
    const actor = await staff();
    return inq.reassign(db, actor, id, ownerId, reassignFx(actor));
  },
  reassignMany: async (ids: string[], ownerId: string) => {
    const actor = await staff();
    return inq.reassignMany(db, actor, ids, ownerId, reassignFx(actor));
  },

  convert: async (id: string, orderInput: Parameters<typeof inq.convert>[3], opts?: Parameters<typeof inq.convert>[4]) => {
    const actor = await staff();
    const fx = await effects(actor);
    return inq.convert(db, actor, id, orderInput, opts, {
      meta: fx.meta,
      assertServiceable: (contact) => assertServiceableD1(db, { postalCode: contact.postalCode, address: [contact.addressLine, contact.city, contact.postalCode].filter(Boolean).join(", ") }),
      assertOnePerson: (input) => assertOnePerson(input as never),
      createOrder: async (input, o) => createOrder(input as never, o as never),
    });
  },

  // The PG input carried the caller's `visible`; here it comes from the session, so it is accepted and ignored.
  resolveForSource: async ({ visible: _visible, ...input }: Parameters<typeof inq.resolveForSource>[2] & { visible?: unknown }) => {
    const actor = await staff();
    return inq.resolveForSource(db, actor, input, await effects(actor));
  },

  listContacts: async (visible: Parameters<typeof inq.listContacts>[1], condition?: Condition, queue?: Queue, bucket?: SQL) => inq.listContacts(db, visible, condition, queue, bucket),
  listForPipeline: async (condition: Condition | undefined, page: PageRequest, sort?: SortState<inq.PipelineSortColumn>, queue?: Queue, bucket?: SQL) =>
    inq.listForPipeline(db, (await staff()).visible, condition, page, sort, queue, bucket),
  queueCounts: async (condition: Condition | undefined, dayStart: number, dayEnd: number) => inq.queueCounts(db, (await staff()).visible, condition, dayStart, dayEnd),
  nextLead: async (condition: Condition | undefined, dayStart: number, dayEnd: number, from?: { publicId: string; dir: "next" | "prev" }) =>
    inq.nextLead(db, (await staff()).visible, condition, dayStart, dayEnd, from),
  recommendedLeads: async (condition: Condition | undefined, dayStart: number, dayEnd: number, limit: number) =>
    inq.recommendedLeads(db, (await staff()).visible, condition, dayStart, dayEnd, limit),
  groupCounts: async (where: SQL | undefined, condition?: Condition) => inq.groupCounts(db, (await staff()).visible, where, condition),
  listNew: async (visible: Parameters<typeof inq.listNew>[1], limit: number) => inq.listNew(db, visible, limit),
  countNew: async (visible: Parameters<typeof inq.countNew>[1]) => inq.countNew(db, visible),
  listActivities: async (id: string) => inq.listActivities(db, await staff(), id),
  findOpenByPhone: async (phone: string) => inq.findOpenByPhone(db, (await staff()).visible, phone),
};
