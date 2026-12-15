import { NotFoundError, zonedDateIso } from "@foundry/commons";
import { eq as facetEq } from "@foundry/commons/model/condition";
import { dayRange } from "@foundry/commons/util/dates";
import { and, eq } from "drizzle-orm";
import { interestToPrefill } from "@/app/(dashboard)/dashboard/_leads/interest-prefill";
import { orderFormCatalog } from "@/app/(dashboard)/dashboard/_order/order-form-catalog";
import type { TimelineActivity } from "@/app/(dashboard)/dashboard/inquiries/[id]/inquiry-timeline";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { loadCatalogSnapshotD1, type CatalogSettings } from "@/lib/catalog/load.d1";
import {
  assertInquiriesVisible,
  listActivities,
  nextLead,
  readInquiry,
} from "@/lib/inquiries/inquiries.service.d1";
import type { SubStatus } from "@/lib/inquiries/status";
import { enabledCategories } from "@/lib/menu/dish-categories.d1";
import { describeActivityActor } from "@/lib/order-activity/order-activity-describe";
import { findExistingByContact } from "@/lib/services/customers.d1";
import { listAssignableStaff } from "@/lib/staff/assignable-staff.d1";
import { orgScope, type Visible } from "@/lib/tenant/org-scope.d1";

export type InquiryDetailActor = {
  id: string | null;
  visible: Visible;
  canReassign: boolean;
  canOrder: boolean;
  ownClient?: string | null;
};

export type InquiryDetailSettings = Omit<CatalogSettings, "timezone"> & { timezone: string; currency: string };

/** The stored JSON also carries ids and ingest notes; the timeline reads only a renewal status change. */
function renewalChange(details: unknown): TimelineActivity["details"] {
  const d = details as TimelineActivity["details"];
  return d && "renewalStatusTo" in d
    ? { renewalStatusFrom: d.renewalStatusFrom ?? null, renewalStatusTo: d.renewalStatusTo ?? null }
    : null;
}

/**
 * Null when missing or another client's. The caller gates inquiry:read; the linked order needs order:read.
 */
export async function inquiryDetailData(
  db: Db,
  actor: InquiryDetailActor,
  id: string,
  settings: InquiryDetailSettings,
  now = Date.now(),
) {
  let inq;
  try {
    await assertInquiriesVisible(db, [id], actor.visible);
    inq = await readInquiry(db, actor, id);
  } catch (e) {
    if (e instanceof NotFoundError) return null;
    throw e;
  }

  const [catalog, slots, existing, [source], [subSource], activities, [owner]] = await Promise.all([
    loadCatalogSnapshotD1(db, settings),
    enabledCategories(db),
    inq.phone || inq.email ? findExistingByContact(db, actor.visible, inq.phone, inq.email) : Promise.resolve(null),
    db.select({ label: s.leadSources.label }).from(s.leadSources).where(eq(s.leadSources.id, inq.sourceId)).limit(1),
    inq.subSourceId
      ? db.select({ label: s.leadSubsources.label }).from(s.leadSubsources).where(eq(s.leadSubsources.id, inq.subSourceId)).limit(1)
      : Promise.resolve([] as { label: string }[]),
    listActivities(db, actor, id),
    inq.currentOwner
      ? db.select({ publicId: s.users.id, name: s.users.name }).from(s.users).where(eq(s.users.id, inq.currentOwner)).limit(1)
      : Promise.resolve([] as { publicId: string; name: string | null }[]),
  ]);

  const enabledSlots = slots.map((slot) => ({ key: slot.key, label: slot.label }));
  const convertCatalog = orderFormCatalog(catalog as never);

  const { prefill, unmatched } = interestToPrefill(
    {
      planInterest: inq.planInterest,
      mealSizeInterest: inq.mealSizeInterest,
      personsInterest: inq.personsInterest,
      frequencyKeyInterest: inq.frequencyKeyInterest,
      eatingDaysInterest: inq.eatingDaysInterest,
      preferredStart: inq.preferredStart,
      postalCode: inq.postalCode,
      quotedPrice: inq.quotedPrice,
    },
    { plans: convertCatalog.plans, mealSizes: convertCatalog.mealSizes, frequencies: convertCatalog.frequencies },
  );

  let convertedOrderHref: string | undefined;
  if (actor.canOrder) {
    if (inq.currentOrderId != null) {
      const [ord] = await db
        .select({ publicId: s.orders.id })
        .from(s.orders)
        .where(and(eq(s.orders.id, inq.currentOrderId), orgScope(s.orders.organizationId, actor.visible)))
        .limit(1);
      if (ord) convertedOrderHref = `/dashboard/orders/${ord.publicId}`;
    } else {
      const last = activities.find((a) => a.orderPublicId != null)?.orderPublicId;
      if (last) convertedOrderHref = `/dashboard/orders/${last}`;
    }
  }

  const { start: dayStart, end: dayEnd } = dayRange(zonedDateIso(now, settings.timezone), settings.timezone);
  const leadScope = actor.id ? facetEq("owner", actor.id) : undefined;
  const [prevLead, next, reassignStaff] = await Promise.all([
    nextLead(db, actor.visible, leadScope, dayStart, dayEnd, { publicId: inq.id, dir: "prev" }),
    nextLead(db, actor.visible, leadScope, dayStart, dayEnd, { publicId: inq.id, dir: "next" }),
    actor.canReassign ? listAssignableStaff(db, actor.visible, actor.ownClient ?? null) : Promise.resolve(null),
  ]);

  const timeline: TimelineActivity[] = activities
    .filter((a) => a.type !== "stage_change" || a.fromSubStatus != null || a.toSubStatus != null || a.orderId != null)
    .map((a) => ({
      publicId: a.id,
      type: a.type,
      note: a.note,
      outcome: a.outcome,
      amount: a.amount,
      nextFollowUpAt: a.nextFollowUpAt,
      fromStage: a.fromStage,
      toStage: a.toStage,
      fromSubStatus: a.fromSubStatus,
      toSubStatus: a.toSubStatus,
      createdAt: a.createdAt,
      actor: describeActivityActor({
        actorName: a.actorName,
        actorEmail: a.actorEmail,
        actorRole: a.actorRole,
        createdBy: a.createdBy ? (true as const) : null,
      }),
      orderRank: actor.canOrder ? a.orderRank : null,
      details: renewalChange(a.details),
    }));

  return {
    inquiryId: inq.id,
    subStatus: inq.subStatus as SubStatus | null,
    nextFollowUpAt: inq.nextFollowUpAt,
    dayStart,
    dayEnd,
    createdAt: inq.createdAt,
    now,
    currency: settings.currency,
    convertedOrderHref,
    contact: {
      fullName: inq.fullName,
      phone: inq.phone,
      whatsappPhone: inq.whatsappPhone,
      email: inq.email,
      leadNumber: inq.leadNumber,
      metaLeadId: inq.metaLeadId,
    },
    canEditContact: inq.stage !== "converted",
    sourceLabel: [source?.label, subSource?.label].filter(Boolean).join(" · "),
    owner: { publicId: owner?.publicId ?? null, name: owner?.name ?? null },
    reassignStaff,
    notes: inq.notes,
    interest: {
      planInterest: inq.planInterest,
      mealSizeInterest: inq.mealSizeInterest,
      personsInterest: inq.personsInterest,
      frequencyKeyInterest: inq.frequencyKeyInterest,
      eatingDaysInterest: inq.eatingDaysInterest,
      preferredStart: inq.preferredStart,
      postalCode: inq.postalCode,
      quotedPrice: inq.quotedPrice,
    },
    activities: timeline,
    catalog: convertCatalog,
    enabledSlots,
    prefill: prefill as Omit<typeof prefill, "durationWeeks" | "persons" | "phone"> & { persons?: number },
    unmatched,
    existing,
    prevLeadHref: prevLead ? `/dashboard/inquiries/${prevLead.publicId}` : undefined,
    nextLeadHref: next ? `/dashboard/inquiries/${next.publicId}` : undefined,
  };
}
