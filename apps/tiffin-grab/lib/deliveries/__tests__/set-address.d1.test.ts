import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { createAddressServiceD1 } from "@/lib/services/addresses.d1";
import { setDeliveryAddress } from "../calendar/address";
import { NOW_2029, seedRows } from "./calendar-fixture";

let h: Awaited<ReturnType<typeof openD1>>;
let zone: string;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  const [z] = await h.db.insert(s.deliveryZones).values({ name: "Z", postalPrefixes: ["T2T", "T3T"], active: true } as never).returning();
  zone = z!.id;
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const zoneFor = async (a: { postalCode: string }) => (/^T[23]T/.test(a.postalCode) ? zone : null);
const book = () => createAddressServiceD1(h.db, { zoneFor, now: () => NOW_2029 });
const away = { addressLine: "9 Elm Ave", city: "Calgary", postalCode: "T3T 3T3" };
const row = (id: string) => h.db.select().from(s.deliveries).where(eq(s.deliveries.id, id)).then((r) => r[0]!);
const note = (orderId: string) => h.db.select().from(s.orderActivities).where(eq(s.orderActivities.orderId, orderId)).then((r) => r.filter((a) => a.type === "delivery_address_changed"));

describe("setDeliveryAddress", () => {
  it("re-addresses one open delivery to a new address, saves it to the book, zones it, logs it, and returns the stop to refresh", async () => {
    const { order, rows: [d, other] } = await seedRows(h.db, [{ date: "2030-01-07" }, { date: "2030-01-08" }]);
    const scope = { userId: order.userId!, orgId: null };
    const out = await setDeliveryAddress(h.db, d!.id, { newAddress: away }, scope, "usr_x", book(), zoneFor, NOW_2029);
    expect(out).toEqual({ refreshIds: [d!.id] });
    expect(await row(d!.id)).toMatchObject({ addressLine: "9 Elm Ave", postalCode: "T3T 3T3", zoneId: zone, fullName: "Test" });
    expect((await row(other!.id)).addressLine).toBeNull();
    expect((await book().list(scope)).map((a) => a.addressLine)).toEqual(["9 Elm Ave"]);
    expect((await note(order.id))[0]!.note).toBe("2030-01-07 delivery address changed to 9 Elm Ave, Calgary, T3T 3T3");
    const saved = (await book().list(scope))[0]!;
    await setDeliveryAddress(h.db, other!.id, { addressId: saved.publicId }, scope, null, book(), zoneFor, NOW_2029);
    expect((await row(other!.id)).addressId).toBe(saved.publicId);
  });

  it("refuses a locked, held or unknown-address delivery and writes nothing; a make-up may be re-addressed", async () => {
    const { order, rows: [locked, held, up] } = await seedRows(h.db, [{ date: "2030-01-07", cutoffAt: Date.UTC(2029, 10, 1) }, { date: "2030-01-08", status: "skipped" }, { date: "2030-01-09" }]);
    const scope = { userId: order.userId!, orgId: null };
    await expect(setDeliveryAddress(h.db, locked!.id, { newAddress: away }, scope, null, book(), zoneFor, NOW_2029)).rejects.toThrow(/locked/);
    await expect(setDeliveryAddress(h.db, held!.id, { newAddress: away }, scope, null, book(), zoneFor, NOW_2029)).rejects.toThrow(/Cannot re-address a skipped delivery/);
    await expect(setDeliveryAddress(h.db, up!.id, { addressId: "adr_nope" }, scope, null, book(), zoneFor, NOW_2029)).rejects.toThrow(/Address not found/);
    expect((await book().list(scope))).toHaveLength(0);
    const far = { addressLine: "5 Far Rd", city: "Vancouver", postalCode: "V6B 1A1" };
    await expect(setDeliveryAddress(h.db, up!.id, { newAddress: far }, scope, null, book(), zoneFor, NOW_2029)).rejects.toThrow(/We don't deliver to that postal code/);
    expect((await book().list(scope))).toHaveLength(0);
    expect((await row(up!.id)).addressLine).toBeNull();
    await h.db.update(s.deliveries).set({ makeupForDeliveryId: locked!.id }).where(eq(s.deliveries.id, up!.id));
    await setDeliveryAddress(h.db, up!.id, { newAddress: away }, scope, null, book(), zoneFor, NOW_2029);
    expect((await row(up!.id)).addressLine).toBe("9 Elm Ave");
  });

  it("another customer's scope cannot re-address the delivery and nothing is written", async () => {
    const { rows: [d] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const stranger = { userId: "usr_stranger", orgId: null };
    await expect(setDeliveryAddress(h.db, d!.id, { newAddress: away }, stranger, null, book(), zoneFor, NOW_2029)).rejects.toThrow(/Delivery not found/);
    expect(await book().list(stranger)).toHaveLength(0);
    expect((await row(d!.id)).addressLine).toBeNull();
  });

  it("a drop-off is checked, saved on the delivery and back onto the address", async () => {
    const { order, rows: [d] } = await seedRows(h.db, [{ date: "2030-01-07" }]);
    const scope = { userId: order.userId!, orgId: null };
    const [tag] = await h.db.insert(s.deliveryStrategyGroups).values({ name: "Apartment", active: true } as never).returning();
    const [lobby] = await h.db.insert(s.deliveryStrategies).values({ name: "Lobby", groupId: tag!.id, active: true } as never).returning();
    await setDeliveryAddress(h.db, d!.id, { newAddress: away, dropOff: { tagId: tag!.id, strategyIds: [lobby!.id] } }, scope, null, book(), zoneFor, NOW_2029);
    expect(await row(d!.id)).toMatchObject({ deliveryTagId: tag!.id, deliveryStrategyIds: [lobby!.id] });
    const [addr] = await h.db.select().from(s.customerAddresses).where(eq(s.customerAddresses.userId, order.userId!));
    expect(addr).toMatchObject({ deliveryTagId: tag!.id, deliveryStrategyIds: [lobby!.id] });
    await expect(setDeliveryAddress(h.db, d!.id, { dropOff: { tagId: "dsg_nope", strategyIds: [] } }, scope, null, book(), zoneFor, NOW_2029)).rejects.toThrow(/place type isn't available/);
    await setDeliveryAddress(h.db, d!.id, { dropOff: { tagId: tag!.id, strategyIds: [] } }, scope, null, book(), zoneFor, NOW_2029);
    expect((await row(d!.id)).deliveryStrategyIds).toEqual([]);
    expect((await note(order.id)).at(-1)!.note).toBe("2030-01-07 drop-off changed");
  });
});
