import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { parseFilterState } from "@foundry/design-system/filters/parse-filter-state";
import { CUSTOMER_ACTIVITY_FACETS } from "@/lib/customer-activity/log-facets";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { listCustomerActivitiesPageD1 } from "./customer-activities-list.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("listCustomerActivitiesPageD1", () => {
  it("lists address, preference and order changes under the customer, filtered by category, actor and text", async () => {
    const { order, user: customer } = await seedOrder(h.db, "active");
    const [staff] = await h.db.insert(s.users).values({ email: "s@example.com", name: "Staffer", role: "admin" } as never).returning();
    const [addr] = await h.db.insert(s.customerAddresses).values({
      userId: customer.id, label: "Home", addressLine: "1 Main St", city: "Toronto", postalCode: "M5V 2T6", province: "ON",
    } as never).returning();
    const at = Date.UTC(2031, 0, 1);
    await h.db.insert(s.auditLog).values([
      { entity: "customer_addresses", entityPublicId: addr!.publicId, operation: "update", changes: { addressLine: { from: "1 Main St", to: "2 Main St" } }, createdBy: staff!.id, createdAt: at + 3 },
      { entity: "customer_addresses", entityPublicId: addr!.publicId, operation: "update", changes: { isDefault: true }, createdBy: customer.id, createdAt: at + 2 },
      { entity: "users", entityPublicId: customer.publicId, operation: "update", changes: { allergens: ["nuts"] }, createdBy: customer.id, createdAt: at + 1 },
      { entity: "users", entityPublicId: customer.publicId, operation: "update", changes: { name: "Other" }, createdBy: customer.id, createdAt: at },
    ] as never);
    await h.db.insert(s.orderActivities).values({ orderId: order.id, type: "paused", note: "paused for travel", createdBy: customer.id, createdAt: at + 4, source: "whatsapp" } as never);

    const all = await listCustomerActivitiesPageD1(h.db, "all", true, undefined, { page: 0, size: 10 });
    expect(all.total).toBe(4);
    expect(all.items.map((r) => r.source)).toEqual(["whatsapp", null, null, null]);
    await h.db.insert(s.orderActivities).values({ orderId: order.id, type: "payment_claimed", note: "etransfer ref 123", createdBy: customer.id, createdAt: at + 9 } as never);
    expect((await listCustomerActivitiesPageD1(h.db, "all", true, undefined, { page: 0, size: 10 })).total).toBe(5);
    expect((await listCustomerActivitiesPageD1(h.db, "all", false, undefined, { page: 0, size: 10 })).total).toBe(4);
    await h.db.delete(s.orderActivities).where(eq(s.orderActivities.type, "payment_claimed"));
    // A viewer who sees no client, or only another one, gets nothing: orders and audit rows alike.
    expect((await listCustomerActivitiesPageD1(h.db, [], true, undefined, { page: 0, size: 10 })).total).toBe(0);
    expect((await listCustomerActivitiesPageD1(h.db, ["org_nobody"], true, undefined, { page: 0, size: 10 })).total).toBe(0);
    expect(all.items.map((r) => [r.actionKey, r.by, r.actorKind])).toEqual([
      ["pause_started", expect.any(String), "customer"],
      ["address_updated", "Staffer", "staff"],
      ["default_address_changed", expect.any(String), "customer"],
      ["dietary_preferences_saved", expect.any(String), "customer"],
    ]);

    const second = await listCustomerActivitiesPageD1(h.db, "all", true, undefined, { page: 1, size: 2 });
    expect(second.items.map((r) => r.actionKey)).toEqual(["default_address_changed", "dietary_preferences_saved"]);

    const staffOnly = await listCustomerActivitiesPageD1(h.db, "all", true, { type: "filter", field: "actorKind", operator: "eq", value: "staff" } as never, { page: 0, size: 10 });
    expect(staffOnly.items.map((r) => r.actionKey)).toEqual(["address_updated"]);

    const prefs = await listCustomerActivitiesPageD1(h.db, "all", true, { type: "filter", field: "category", operator: "in", value: ["preferences"] } as never, { page: 0, size: 10 });
    expect(prefs.items.map((r) => r.actionKey)).toEqual(["dietary_preferences_saved"]);

    const search = (q: string) => parseFilterState(CUSTOMER_ACTIVITY_FACETS, { q });
    const nuts = search("NUTS");
    expect((await listCustomerActivitiesPageD1(h.db, "all", true, nuts.condition, nuts.page)).items.map((r) => r.actionKey)).toEqual(["dietary_preferences_saved"]);
    const travel = search("travel");
    expect((await listCustomerActivitiesPageD1(h.db, "all", true, travel.condition, travel.page)).items.map((r) => r.actionKey)).toEqual(["pause_started"]);
  });
});
