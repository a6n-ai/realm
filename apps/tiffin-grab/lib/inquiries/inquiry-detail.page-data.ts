import { eq } from "drizzle-orm";
import { NotFoundError, zonedDateIso } from "@foundry/commons";
import { eq as facetEq } from "@foundry/commons/model/condition";
import { dayRange } from "@foundry/commons/util/dates";
import { interestToPrefill } from "@/app/(dashboard)/dashboard/_leads/interest-prefill";
import { orderFormCatalog } from "@/app/(dashboard)/dashboard/_order/order-form-catalog";
import type { TimelineActivity } from "@/app/(dashboard)/dashboard/inquiries/[id]/inquiry-timeline";
import { db } from "@/db/client";
import { leadSources, leadSubsources, orders, users } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { requestNow } from "@/lib/dates/request-now";
import { assertInquiriesVisible, inquiriesService } from "@/lib/inquiries/inquiries.service";
import type { SubStatus } from "@/lib/inquiries/status";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { describeActivityActor } from "@/lib/order-activity/order-activity-describe";
import { findExistingByContact } from "@/lib/services/customers.service";
import { getAppSettings } from "@/lib/settings";
import { listAssignableStaff } from "@/lib/staff/assignable-staff";
import { canReassign } from "@/lib/staff/reassign";

/** The stored JSON also carries ids and ingest notes; the timeline reads only a renewal status change. */
function renewalChange(details: unknown): TimelineActivity["details"] {
  const d = details as TimelineActivity["details"];
  return d && "renewalStatusTo" in d ? { renewalStatusFrom: d.renewalStatusFrom ?? null, renewalStatusTo: d.renewalStatusTo ?? null } : null;
}

/**
 * One inquiry as the viewer may see it; null when there is none (or it belongs to another franchise).
 * The page guard (inquiry:read) stays in each app; the linked order needs order:read. Internal ids stay here.
 */
export async function inquiryDetailData(id: string) {
  const session = await getSession();
  let inq;
  try {
    await assertInquiriesVisible([id], await resolveSessionVisibleOrgIds(session));
    inq = await inquiriesService.read(id);
  } catch (e) {
    if (e instanceof NotFoundError) return null;
    throw e;
  }

  const [catalog, slots, existing, [source], [subSource], activities, { currency, timezone }, [owner], mayReassign, canOrder] = await Promise.all([
    loadCatalogSnapshot(),
    dishCategoriesService.enabledCategories(),
    inq.phone || inq.email ? findExistingByContact(inq.phone, inq.email) : null,
    db.select({ label: leadSources.label }).from(leadSources).where(eq(leadSources.id, inq.sourceId)).limit(1),
    inq.subSourceId
      ? db.select({ label: leadSubsources.label }).from(leadSubsources).where(eq(leadSubsources.id, inq.subSourceId)).limit(1)
      : Promise.resolve([] as { label: string }[]),
    inquiriesService.listActivities(id),
    getAppSettings(),
    inq.currentOwner
      ? db.select({ publicId: users.publicId, name: users.name }).from(users).where(eq(users.id, inq.currentOwner)).limit(1)
      : Promise.resolve([] as { publicId: string; name: string | null }[]),
    canReassign(),
    can({ order: ["read"] }),
  ]);
  // Same default scope as the list's landing view: the viewer's own leads.
  const viewer = session?.user.id;

  const enabledSlots = slots.map((s) => ({ key: s.key, label: s.label }));
  const convertCatalog = orderFormCatalog(catalog);

  // Lossless mapping of the lead's stated interest → order-form prefill, with the
  // free-text it couldn't match surfaced separately for the convert context header.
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
  if (canOrder) {
    if (inq.currentOrderId != null) {
      const [ord] = await db.select({ publicId: orders.publicId }).from(orders).where(eq(orders.id, inq.currentOrderId)).limit(1);
      if (ord) convertedOrderHref = `/dashboard/orders/${ord.publicId}`;
    } else {
      // No open round (e.g. its order was cancelled): link the newest order the timeline records.
      const last = activities.find((a) => a.orderPublicId != null)?.orderPublicId;
      if (last) convertedOrderHref = `/dashboard/orders/${last}`;
    }
  }

  const now = requestNow();
  const { start: dayStart, end: dayEnd } = dayRange(zonedDateIso(now, timezone), timezone);
  // Recommended-lead cycle around this one (see nextLead), in the viewer's own leads.
  const leadScope = viewer ? facetEq("owner", viewer) : undefined;
  const [prevLead, nextLead, reassignStaff] = await Promise.all([
    inquiriesService.nextLead(leadScope, dayStart, dayEnd, { publicId: inq.publicId, dir: "prev" }),
    inquiriesService.nextLead(leadScope, dayStart, dayEnd, { publicId: inq.publicId, dir: "next" }),
    mayReassign ? listAssignableStaff() : null,
  ]);

  // Status changes from the old stage model (no sub-status recorded) are noise now; notes, calls and the rest stay.
  const timeline: TimelineActivity[] = activities
    .filter((a) => a.type !== "stage_change" || a.fromSubStatus != null || a.toSubStatus != null || a.orderId != null)
    .map((a) => ({
      publicId: a.publicId,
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
    actor: describeActivityActor(a),
    orderRank: canOrder ? a.orderRank : null,
    details: renewalChange(a.details),
  }));

  return {
    inquiryId: inq.publicId,
    subStatus: inq.subStatus as SubStatus | null,
    nextFollowUpAt: inq.nextFollowUpAt,
    dayStart,
    dayEnd,
    createdAt: inq.createdAt,
    now,
    currency,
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
    // The form schema types coerced fields `unknown`, which cannot cross the wire; the prefill never sets durationWeeks or phone.
    prefill: prefill as Omit<typeof prefill, "durationWeeks" | "persons" | "phone"> & { persons?: number },
    unmatched,
    existing,
    prevLeadHref: prevLead ? `/dashboard/inquiries/${prevLead.publicId}` : undefined,
    nextLeadHref: nextLead ? `/dashboard/inquiries/${nextLead.publicId}` : undefined,
  };
}
