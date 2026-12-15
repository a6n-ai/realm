import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import type { InquiryDetailSettings } from "@/lib/inquiries/inquiry-detail.page-data.d1";
import { inquiryDetailData } from "../inquiry-detail.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let orgA: string;
let orgB: string;
let staffA: string;
let inqId: string;
let orderId: string;
let depId: string;

const settings: InquiryDetailSettings = {
  minTiffinsPerWeek: 2,
  maxTiffinsPerWeek: 14,
  timezone: "America/Toronto",
  maxDiscountPct: 25,
  cutoffHour: 12,
  standingCutoffHour: 18,
  weeklyCutoffs: undefined,
  currency: "CAD",
};

beforeAll(async () => {
  h = await openD1();
  const [oa, ob] = await h.db.insert(s.organization).values([{ name: "Org A", clientCode: "OA" }, { name: "Org B", clientCode: "OB" }] as never).returning();
  orgA = oa!.id;
  orgB = ob!.id;
  const [st] = await h.db.insert(s.users).values({ email: "s@a.com", role: "admin", name: "Staff A", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
  staffA = st!.id;
  await h.db.insert(s.member).values({ organizationId: orgA, userId: staffA, role: "admin", createdAt: new Date() } as never);
  const [src] = await h.db.insert(s.leadSources).values({ key: "web", label: "Website" } as never).returning();
  const seeded = await seedOrder(h.db);
  await h.db.update(s.orders).set({ organizationId: orgA } as never).where(eq(s.orders.id, seeded.order.id));
  await h.db.update(s.users).set({ phone: "+14035550142" } as never).where(eq(s.users.id, seeded.user.id));
  orderId = seeded.order.id;
  depId = seeded.order.deploymentId;
  const [inq] = await h.db
    .insert(s.inquiries)
    .values({
      fullName: "Meera",
      phone: "+14035550142",
      sourceId: src!.id,
      stage: "converted",
      subStatus: "took_plan",
      currentOwner: staffA,
      currentOrderId: orderId,
      organizationId: orgA,
      quotedPrice: "14.50",
    } as never)
    .returning();
  inqId = inq!.id;
  await h.db.insert(s.inquiryActivities).values({
    inquiryId: inqId,
    orderId,
    organizationId: orgA,
    type: "note",
    note: "Interested in veg tiffin",
    createdBy: staffA,
    createdAt: Date.now(),
  } as never);
});

afterAll(async () => {
  await h.close();
});

describe("inquiry-detail.page-data.d1", () => {
  it("hydrates inquiry detail with order link, timeline actor and reassign staff when permitted", async () => {
    const res = await inquiryDetailData(h.db, { id: staffA, visible: [orgA], canReassign: true, canOrder: true, ownClient: orgA }, inqId, settings);
    expect(res).not.toBeNull();
    expect(res!.inquiryId).toBe(inqId);
    expect(res!.convertedOrderHref).toBe(`/dashboard/orders/${orderId}`);
    expect(res!.interest.quotedPrice).toBe("14.50");
    expect(res!.activities[0]!.actor).toEqual({ label: "Staff A", kind: "staff" });
    expect(res!.reassignStaff?.map((r) => r.publicId)).toContain(staffA);
    expect(res!.existing?.publicId).toBeTruthy();
  });

  it("hides order link without order:read and fails closed on hidden or empty org scopes", async () => {
    const noOrder = await inquiryDetailData(h.db, { id: staffA, visible: [orgA], canReassign: false, canOrder: false }, inqId, settings);
    expect(noOrder!.convertedOrderHref).toBeUndefined();
    expect(noOrder!.reassignStaff).toBeNull();

    expect(await inquiryDetailData(h.db, { id: staffA, visible: [orgB], canReassign: true, canOrder: true }, inqId, settings)).toBeNull();
    expect(await inquiryDetailData(h.db, { id: staffA, visible: [], canReassign: true, canOrder: true }, inqId, settings)).toBeNull();
  });
});
