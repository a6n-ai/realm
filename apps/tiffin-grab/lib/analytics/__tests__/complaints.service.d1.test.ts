import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { buildAnalyticsScope } from "../metrics/scope.d1";
import {
  getByCategory,
  getByPlan,
  getByZone,
  getComplaintDaily,
  getComplaintKpis,
  getNeedsAttention,
  getPriorityMix,
  getRepeatCustomers,
  getStatusMix,
  getTopIssues,
} from "../complaints.service.d1";

const TZ = "America/Toronto";
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

describe("complaints.service.d1", () => {
  it("computes complaint KPIs, Toronto-zoned daily activity, breakdowns, repeat customers, needs attention, and org isolation", async () => {
    const mar10 = Date.parse("2026-03-10T16:00:00Z");
    const mar11Late = Date.parse("2026-03-12T02:30:00Z"); // 22:30 EDT Mar 11 in Toronto
    const now = Date.parse("2026-03-13T16:00:00Z");

    const a1 = await seedOrder(h.db, "active");
    const orgId = a1.org.id;
    await h.db.update(s.plans).set({ name: "Veg Plan" }).where(eq(s.plans.id, a1.order.planId));
    await h.db.insert(s.deliveries).values([
      { orderId: a1.order.id, organizationId: orgId, deliveryDate: "2026-03-10", status: "scheduled", optimoCompletionStatus: "success", cutoffAt: mar10, tiffinUnits: 2 },
      { orderId: a1.order.id, organizationId: orgId, deliveryDate: "2026-03-11", status: "scheduled", optimoCompletionStatus: "success", cutoffAt: mar10, tiffinUnits: 3 },
    ] as never);

    // Ticket 1: open, urgent, unanswered ("New"), last activity mar11Late -> 2026-03-11 Toronto
    const [t1] = await h.db.insert(s.tickets).values({
      raisedBy: a1.user.id,
      orderId: a1.order.id,
      organizationId: orgId,
      subject: "Missing sabzi",
      category: "food_meal",
      subcategory: "missing_item",
      status: "open",
      priority: "urgent",
      createdAt: mar10,
    } as never).returning();
    await h.db.insert(s.ticketMessages).values({
      ticketId: t1!.id,
      authorId: a1.user.id,
      authorType: "customer",
      body: "Where is sabzi?",
      organizationId: orgId,
      createdAt: mar11Late,
    } as never);

    // Ticket 2 (same user -> repeat customer): resolved after 2 hours, high priority, has staff reply
    const [t2] = await h.db.insert(s.tickets).values({
      raisedBy: a1.user.id,
      orderId: a1.order.id,
      organizationId: orgId,
      subject: "Late drop",
      category: "delivery",
      subcategory: "late_delivery",
      status: "resolved",
      priority: "high",
      createdAt: mar10,
      closedAt: mar10 + 7_200_000,
    } as never).returning();
    await h.db.insert(s.ticketMessages).values({
      ticketId: t2!.id,
      authorId: a1.user.id,
      authorType: "staff",
      body: "Sorry!",
      organizationId: orgId,
      createdAt: mar10 + 1000,
    } as never);

    // Ticket 3 (feedback — excluded from complaint KPIs, included in getByCategory)
    const [t3] = await h.db.insert(s.tickets).values({
      raisedBy: a1.user.id,
      orderId: a1.order.id,
      organizationId: orgId,
      subject: "Great food",
      category: "feedback",
      subcategory: "compliment",
      status: "open",
      priority: "low",
      createdAt: mar10,
    } as never).returning();
    void t3;

    // Other org ticket + delivery (must never appear)
    const other = await seedOrder(h.db, "active");
    await h.db.insert(s.deliveries).values({
      orderId: other.order.id,
      organizationId: other.org.id,
      deliveryDate: "2026-03-10",
      status: "scheduled",
      optimoCompletionStatus: "success",
      cutoffAt: mar10,
      tiffinUnits: 10,
    } as never);
    await h.db.insert(s.tickets).values({
      raisedBy: other.user.id,
      orderId: other.order.id,
      organizationId: other.org.id,
      subject: "Other org",
      category: "food_meal",
      subcategory: "food_quality",
      status: "open",
      priority: "urgent",
      createdAt: mar10,
    } as never);

    const scope = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [orgId], TZ, now);

    // 2 complaints (t1, t2), 5 delivered tiffins -> 2/5 * 100 = 40 perHundredTiffins; 1 open, 1 resolved -> 50% rate, 2.0 hrs avg
    expect(await getComplaintKpis(h.db, scope)).toEqual({
      total: 2,
      open: 1,
      resolved: 1,
      resolutionRatePct: 50,
      avgResolutionHours: 2,
      perHundredTiffins: 40,
      deliveredTiffins: 5,
    });

    expect(await getComplaintDaily(h.db, scope)).toEqual([
      { iso: "2026-03-10", n: 1 },
      { iso: "2026-03-11", n: 1 },
    ]);

    const cats = await getByCategory(h.db, scope);
    expect(cats.find((c) => c.value === "feedback")).toMatchObject({ n: 1, isComplaint: false });
    expect(cats.find((c) => c.value === "food_meal")).toMatchObject({ n: 1, isComplaint: true });
    expect(cats.find((c) => c.value === "delivery")).toMatchObject({ n: 1, isComplaint: true });

    const statuses = await getStatusMix(h.db, scope);
    expect(Object.fromEntries(statuses.map((x) => [x.value, x.n]))).toEqual({
      new: 1,
      open: 0,
      in_progress: 0,
      waiting_on_customer: 0,
      resolved: 1,
      closed: 0,
    });

    expect(await getPriorityMix(h.db, scope)).toEqual([
      { value: "urgent", n: 1 },
      { value: "high", n: 1 },
      { value: "normal", n: 0 },
      { value: "low", n: 0 },
    ]);

    expect(await getTopIssues(h.db, scope, 8)).toHaveLength(2);
    expect(await getRepeatCustomers(h.db, scope, 8)).toEqual([
      {
        publicId: a1.user.id,
        name: null,
        email: a1.user.email,
        n: 2,
        lastAt: mar10,
        topCategory: "delivery",
        topCategoryLabel: "Delivery",
      },
    ]);
    expect(await getByPlan(h.db, scope)).toEqual([{ value: expect.any(String), label: "Veg Plan", n: 2 }]);
    expect(await getByZone(h.db, scope)).toEqual([{ value: "__not_linked__", label: "Not linked to an order", n: 2 }]);

    // t1 is urgent, overdue (lastMessage mar11Late < now - 24h), and unanswered; 1 repeat customer
    expect(await getNeedsAttention(h.db, scope, now)).toEqual({
      urgent: 1,
      overdue: 1,
      unanswered: 1,
      repeatCustomers: 1,
    });

    const empty = buildAnalyticsScope({ from: "2026-03-01", to: "2026-03-31" }, [], TZ, now);
    expect(await getComplaintKpis(h.db, empty)).toMatchObject({ total: 0, deliveredTiffins: 0 });
    expect(await getComplaintDaily(h.db, empty)).toEqual([]);
    expect(await getRepeatCustomers(h.db, empty)).toEqual([]);
    expect(await getNeedsAttention(h.db, empty, now)).toEqual({ urgent: 0, overdue: 0, unanswered: 0, repeatCustomers: 0 });
  });
});
