import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { defaultOwnerD1, inquiryOwnerD1 } from "../default-owner.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const k = Math.random().toString(36).slice(2, 6);
const staff = async (name: string, role = "admin", extra: object = {}) =>
  ((await h.db.insert(s.users).values({ email: `${name}${k}@example.com`, role, ...extra, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning()) as { id: string }[])[0]!.id;

describe("defaultOwnerD1", () => {
  it("nobody at all is null; a customer acting does not own it", async () => {
    const customer = await staff("cust", "user");
    expect(await defaultOwnerD1(h.db, customer, "order")).toBeNull();
  });

  it("staff acting owns it", async () => {
    const me = await staff("me");
    expect(await defaultOwnerD1(h.db, me, "order")).toBe(me);
  });

  it("with no pool, active staff are rotated round robin and the cursor advances; inactive and system users are skipped", async () => {
    const a = await staff("a"), b = await staff("b");
    await staff("gone", "admin", { status: "suspended" });
    await staff("bot", "admin", { isSystem: true });
    const picks = [await defaultOwnerD1(h.db, null, "order"), await defaultOwnerD1(h.db, null, "order"), await defaultOwnerD1(h.db, null, "order")];
    const bot = (await h.db.select({ id: s.users.id }).from(s.users).where(eq(s.users.isSystem, true)))[0]!.id;
    expect(picks).not.toContain(bot);
    const active = (await h.db.select({ id: s.users.id }).from(s.users).where(eq(s.users.status, "active"))).map((u) => u.id);
    expect(picks.every((id) => active.includes(id!))).toBe(true);
    expect(new Set(picks).size).toBe(3); // three active staff (me, a, b), each once
    expect(await defaultOwnerD1(h.db, null, "order")).toBe(picks[0]); // wraps
    const [row] = await h.db.select({ la: s.app.leadAssignment }).from(s.app);
    expect((row!.la as { cursor: Record<string, string> }).cursor.orders).toBe(picks[0]) // the wrap call was the last;
    void a; void b;
  });

  it("a configured order pool wins over all staff, and the inquiry pool backs it up", async () => {
    const lonely = await staff("pooled");
    const inq = await staff("inq");
    await h.db.insert(s.ownerPool).values({ entity: "inquiry", userId: inq, weight: 1 } as never);
    expect(await defaultOwnerD1(h.db, null, "order")).toBe(inq);
    await h.db.insert(s.ownerPool).values({ entity: "order", userId: lonely, weight: 1 } as never);
    expect(await defaultOwnerD1(h.db, null, "order")).toBe(lonely);
  });

  it("the percentage strategy follows the roll and leaves the cursor alone", async () => {
    const x = await staff("px"), y = await staff("py");
    await h.db.update(s.app).set({ leadAssignment: { strategy: "round_robin", perSource: {}, cursor: {}, orders: { strategy: "percentage" } } } as never);
    expect((await h.db.select({ id: s.app.id }).from(s.app)).length).toBe(1);
    await h.db.delete(s.ownerPool);
    await h.db.insert(s.ownerPool).values([{ entity: "order", userId: x, weight: 1 }, { entity: "order", userId: y, weight: 3 }] as never);
    const [first, second] = [x, y].sort((p, q) => p.localeCompare(q));
    expect(await defaultOwnerD1(h.db, null, "order", 0.1)).toBe(first);
    expect(await defaultOwnerD1(h.db, null, "order", 0.99)).toBe(second);
    const [row] = await h.db.select({ la: s.app.leadAssignment }).from(s.app).where(eq(s.app.id, (await h.db.select({ id: s.app.id }).from(s.app))[0]!.id));
    expect((row!.la as { cursor: object }).cursor).toEqual({});
  });

  it("an inquiry takes its source pool first, then the default inquiry pool; staff acting owns it", async () => {
    const [src] = (await h.db.insert(s.leadSources).values({ key: `src${k}`, label: "S" } as never).returning()) as { id: string }[];
    const sp = await staff("srcpool"), dp = await staff("defpool"), me = await staff("actor");
    await h.db.delete(s.ownerPool);
    await h.db.insert(s.ownerPool).values([{ entity: "inquiry", userId: dp, weight: 1 }, { entity: "inquiry", userId: sp, weight: 1, sourceId: src!.id }] as never);
    expect(await inquiryOwnerD1(h.db, src!.id, "x", null)).toBe(sp);
    expect(await inquiryOwnerD1(h.db, "none", "x", null)).toBe(dp);
    expect(await inquiryOwnerD1(h.db, src!.id, "x", me)).toBe(me);
  });
});
