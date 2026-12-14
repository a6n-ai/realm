import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { NOW_2029, seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { createAddressServiceD1, type AddressDeps } from "../addresses.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let zone: string;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  [{ id: zone }] = (await h.db.insert(s.deliveryZones).values({ name: "Test zone", postalPrefixes: ["T2T", "T3T"], active: true } as never).returning()) as [{ id: string }];
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const deps: AddressDeps = { zoneFor: async (a) => (/^T[23]T/.test(a.postalCode) ? zone : null), now: () => NOW_2029 };
const svc = () => createAddressServiceD1(h.db, deps);
const home = { addressLine: "1 Main St", city: "Calgary", postalCode: "T2T 2T2" };
const away = { addressLine: "9 Elm Ave", city: "Calgary", postalCode: "T3T 3T3" };
const order = (id: string) => h.db.select().from(s.orders).where(eq(s.orders.id, id)).then((r) => r[0]!);
const delivery = (id: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.id, id)).then((r) => r[0]!);

async function setup() {
  const seeded = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08", cutoffAt: Date.UTC(2029, 10, 1) }, { date: "2030-01-09" }]);
  const scope = { userId: seeded.order.userId!, orgId: null };
  const a = await svc().create(scope, home);
  await h.db.update(s.orders).set({ addressId: a.id, addressLine: "1 Main St", city: "Calgary", postalCode: "T2T 2T2" }).where(eq(s.orders.id, seeded.order.id));
  return { ...seeded, scope, a };
}

describe("address book on D1", () => {
  it("the first address is the default and mirrors onto the profile; the same place is reused or refused; labels stay unique", async () => {
    const { scope, a, order: o } = await setup();
    expect(a).toMatchObject({ label: "Home", isDefault: true });
    expect((await h.db.select().from(s.users).where(eq(s.users.id, o.userId!)))[0]).toMatchObject({ addressLine: "1 Main St", postalCode: "T2T 2T2" });
    expect((await svc().create(scope, { ...home, addressLine: "1 main st." }, { ifExists: "reuse" })).id).toBe(a.id);
    await expect(svc().create(scope, home)).rejects.toThrow(/already saved as "Home"/);
    await expect(svc().create(scope, { ...away, label: "home" })).rejects.toThrow(/already have an address called/);
    const b = await svc().create(scope, away);
    expect(b).toMatchObject({ label: "9 Elm Ave", isDefault: false });
    expect((await svc().list(scope)).map((r) => r.label)).toEqual(["Home", "9 Elm Ave"]);
  });

  it("two first addresses at once leave exactly one default", async () => {
    const { order: o } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const scope = { userId: o.userId!, orgId: null };
    await Promise.all([svc().create(scope, home), svc().create(scope, away)]);
    const rows = await svc().list(scope);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.isDefault)).toHaveLength(1);
  });

  it("a new default moves the plan and its open days, not a day sent elsewhere on purpose; closed days keep the old address", async () => {
    const { scope, a, order: o, rows: [open, closed, own] } = await setup();
    await h.db.update(s.deliveries).set({ addressId: a.id, addressLine: "7 Own Rd", city: "Calgary", postalCode: "T2T 2T2" }).where(eq(s.deliveries.id, own!.id));
    const b = await svc().create(scope, away);
    await svc().setDefault(scope, b.id);
    const after = await order(o.id);
    expect(after).toMatchObject({ addressId: b.id, addressLine: "9 Elm Ave", postalCode: "T3T 3T3", zoneId: zone });
    expect((await delivery(own!.id)).addressLine).toBe("7 Own Rd");
    expect((await delivery(open!.id)).addressLine).toBeNull();
    expect(await delivery(closed!.id)).toMatchObject({ addressLine: "1 Main St", postalCode: "T2T 2T2" });
    const note = (await h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, o.id))).find((r) => r.type === "delivery_address_changed");
    expect(note?.note).toContain("Plan address changed to 9 Elm Ave, Calgary, T3T 3T3");
    expect((await svc().list(scope)).find((r) => r.isDefault)!.publicId).toBe(b.id);
    await svc().setDefault(scope, b.id);
  });

  it("editing the default moves the plan; an out-of-zone edit is refused and writes nothing", async () => {
    const { scope, a, order: o } = await setup();
    await svc().update(scope, a.id, { ...home, addressLine: "2 Main St" });
    expect(await order(o.id)).toMatchObject({ addressLine: "2 Main St", addressId: a.id });
    await expect(svc().update(scope, a.id, { ...home, postalCode: "V6B 1A1" })).rejects.toThrow(/We don't deliver to V6B 1A1/);
    expect((await svc().getRow(scope, a.id)).postalCode).toBe("T2T 2T2");
    expect((await order(o.id)).postalCode).toBe("T2T 2T2");
  });

  it("archiving a non-default moves its plan to the default; the only default in use cannot go; repeats are safe", async () => {
    const { scope, a, order: o } = await setup();
    const b = await svc().create(scope, away);
    await h.db.update(s.orders).set({ addressId: b.id }).where(eq(s.orders.id, o.id));
    expect(await svc().archive(scope, b.id)).toEqual({ movedToDefault: true });
    expect((await order(o.id)).addressId).toBe(a.id);
    await expect(svc().archive(scope, a.id)).rejects.toThrow(/Upcoming deliveries still use this address/);
    await expect(svc().getRow(scope, b.id)).rejects.toThrow(/Address not found/);
  });
});
