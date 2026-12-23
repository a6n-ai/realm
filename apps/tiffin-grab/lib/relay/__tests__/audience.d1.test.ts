import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { countAudience, resolveAudiencePage } from "../audience.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let paidUserId: string;
let paidEmail: string;
let optOutEmail: string;
let groupId: string;

beforeAll(async () => {
  h = await openD1();
  const a = await seedOrder(h.db, "active");
  await h.db.update(s.orders).set({ total: "120.00" } as never).where(eq(s.orders.id, a.order.id));
  paidUserId = a.user.id;
  paidEmail = a.user.email;
  await h.db.insert(s.payments).values({
    orderId: a.order.id,
    amount: "120.00",
    status: "paid",
    method: "stripe",
    organizationId: a.order.organizationId,
  } as never);

  const b = await seedOrder(h.db, "active");
  await h.db.update(s.orders).set({ total: "50.00" } as never).where(eq(s.orders.id, b.order.id));
  optOutEmail = b.user.email;
  await h.db.update(s.users).set({ notifyEmail: false } as never).where(eq(s.users.id, b.user.id));
  await h.db.insert(s.payments).values({
    orderId: b.order.id,
    amount: "50.00",
    status: "paid",
    method: "stripe",
    organizationId: b.order.organizationId,
  } as never);

  const [grp] = await h.db.insert(s.customerGroups).values({ name: "VIP", filters: {} } as never).returning();
  groupId = grp!.id;
  await h.db.insert(s.customerGroupMembers).values({ groupId, userId: paidUserId } as never);
});

afterAll(async () => {
  await h.close();
});

describe("audience.d1", () => {
  it("resolves active, group, segment (with cents spend), and mix audiences excluding notifyEmail=false", async () => {
    const active = await resolveAudiencePage(h.db, "active_customers", null, 10);
    expect(active.recipients.map((r) => r.email)).toEqual([paidEmail]);
    expect(active.recipients[0]!.consent).toBe("implied");

    const byGroup = await resolveAudiencePage(h.db, `group:${groupId}`, null, 10);
    expect(byGroup.recipients.map((r) => r.email)).toEqual([paidEmail]);

    const segMatch = await resolveAudiencePage(h.db, `segment:${JSON.stringify({ minTotalSpend: 100 })}`, null, 10);
    expect(segMatch.recipients.map((r) => r.email)).toEqual([paidEmail]);

    const segMiss = await resolveAudiencePage(h.db, `segment:${JSON.stringify({ minTotalSpend: 200 })}`, null, 10);
    expect(segMiss.recipients).toEqual([]);

    const mix = `mix:${JSON.stringify({ a: 1, g: [groupId] })}`;
    expect(await countAudience(h.db, mix)).toBe(1);
    const mixPage = await resolveAudiencePage(h.db, mix, null, 10);
    expect(mixPage.recipients.map((r) => r.email)).not.toContain(optOutEmail);
  });
});
