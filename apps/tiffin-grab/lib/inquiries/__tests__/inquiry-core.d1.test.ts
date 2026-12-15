import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { addActivity, resolveOwner, resolveSource, resolveZoneId, stageRank } from "../inquiry-core.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let sourceId: string;
let staffId: string;
let sysId: string;
let zoneId: string;

beforeAll(async () => {
  h = await openD1();
  const [src] = await h.db.insert(s.leadSources).values({ key: "instagram", label: "Instagram", isInbound: true } as never).returning();
  sourceId = src!.id;
  await h.db.insert(s.leadSubsources).values({ sourceId, key: "reels", label: "Reels" } as never);
  const [staff, sys] = await h.db
    .insert(s.users)
    .values([
      { email: "staff@x.com", role: "admin", name: "Staff", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() },
      { email: "sys@x.com", role: "admin", name: "System", isSystem: true, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() },
    ] as never)
    .returning();
  staffId = staff!.id;
  sysId = sys!.id;
  const [zone] = await h.db
    .insert(s.deliveryZones)
    .values({ name: "Core", postalPrefixes: ["M5"], slotWindow: "5-7", active: true } as never)
    .returning();
  zoneId = zone!.id;
});

afterAll(async () => {
  await h.close();
});

describe("inquiry-core.d1", () => {
  it("ranks stages follow_up > contacted = quoted > new > converted > lost", () => {
    expect(stageRank("follow_up")).toBeGreaterThan(stageRank("contacted"));
    expect(stageRank("contacted")).toBe(stageRank("quoted"));
    expect(stageRank("quoted")).toBeGreaterThan(stageRank("new"));
    expect(stageRank("new")).toBeGreaterThan(stageRank("converted"));
    expect(stageRank("converted")).toBeGreaterThan(stageRank("lost"));
  });

  it("addActivity inherits inquiry currentOrderId and organizationId unless specified", async () => {
    const { order } = await seedOrder(h.db);
    const [inq] = await h.db
      .insert(s.inquiries)
      .values({ fullName: "Neha", phone: "+16475551100", sourceId, currentOrderId: order.id, organizationId: order.organizationId } as never)
      .returning();

    const a1 = await addActivity(h.db, { inquiryId: inq!.id, type: "note", note: "checked in" });
    expect(a1.orderId).toBe(order.id);
    expect(a1.organizationId).toBe(order.organizationId);

    const a2 = await addActivity(h.db, { inquiryId: inq!.id, orderId: null, type: "call", note: "standalone" });
    expect(a2.orderId).toBeNull();
  });

  it("resolveSource resolves source and source-scoped subsource and rejects unknown sources", async () => {
    const hit = await resolveSource(h.db, "instagram", "reels");
    expect(hit.sourceId).toBe(sourceId);
    expect(hit.subSourceId).toBeTruthy();
    expect(hit.isInbound).toBe(true);

    const missingSub = await resolveSource(h.db, "instagram", "unknown_sub");
    expect(missingSub.subSourceId).toBeNull();

    await expect(resolveSource(h.db, "nope")).rejects.toThrow(ValidationError);
  });

  it("resolveOwner keeps active staff actors and falls back to staff pool or system user", async () => {
    expect(await resolveOwner(h.db, sourceId, "instagram", staffId)).toBe(staffId);
    expect(await resolveOwner(h.db, sourceId, "instagram", null)).toBe(staffId);

    await h.db.update(s.users).set({ status: "inactive" } as never).where(eq(s.users.id, staffId));
    expect(await resolveOwner(h.db, sourceId, "instagram", null)).toBe(sysId);
    await h.db.update(s.users).set({ status: "active" } as never).where(eq(s.users.id, staffId));
  });

  it("resolveZoneId matches postal prefix and returns null when empty or unserved", async () => {
    expect(await resolveZoneId(h.db, undefined)).toBeNull();
    expect(await resolveZoneId(h.db, "M5V 2T6")).toBe(zoneId);
    expect(await resolveZoneId(h.db, "L4T 1A1")).toBeNull();
  });
});
