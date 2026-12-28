import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ALL_MEALS, mealSizeStmts, TEST_ORG, days } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createDispatchService } from "../../dispatch/service";
import { removeAddress } from "../../subscribe/account/service";
import { myDeliveries } from "../../subscribe/customer";
import { createOrderService, withoutContact } from "../service";

// Tue 8 Dec 2026, 10:00 in Dubai. Six days from Wed 9: 9, 10, 11, 12, 14, 15.
const NOW = Date.parse("2026-12-08T06:00:00Z");
// Thu 10 Dec, 10:00 in Dubai: the cut-offs of the 9th, 10th are gone.
const LATER = Date.parse("2026-12-10T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (now = NOW) => createOrderService(getDb(env), TEST_ORG, () => now);
const HOME = "Villa 12, Al Barsha, Dubai";
const OFFICE = "Tower 1, Marina, Dubai";
let id: string;

beforeAll(applyMigrations);

beforeEach(async () => {
  const address = (aid: string, building: string, area: string, isDefault: number) =>
    env.DB.prepare(`insert into customer_addresses (id, created_at, updated_at, organization_id, customer_id, building, area, is_default)
      values (?, ?, ?, ?, 'cus_a', ?, ?, ?)`).bind(aid, NOW, NOW, TEST_ORG, building, area, isDefault);
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    env.DB.prepare("delete from customer_addresses"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, phone) values ('cus_a', ?, ?, ?, 'Asha', '0501234567')").bind(NOW, NOW, TEST_ORG),
    address("cad_a", "Villa 12", "Al Barsha", 1),
    address("cad_b", "Tower 1", "Marina", 0),
  ]);
  const res = await svc().create({ customerId: "cus_a", mealSizeId: "msz_full", meals: ALL_MEALS, ...days(6), startDate: "2026-12-09" }, owner);
  if (!res.ok) throw new Error(res.code);
  id = res.id;
});

const dayOf = async (date: string) => (await svc().get(id))!.deliveries.find((d) => d.date === date)!;

test("one day can go to another saved address and back", async () => {
  expect(await svc().setDayAddress(id, "2026-12-11", "cad_b", owner)).toEqual({ ok: true, id });
  expect((await dayOf("2026-12-11")).addressText).toBe(OFFICE);
  expect((await dayOf("2026-12-12")).addressText).toBeNull();
  expect((await svc().get(id))!.addressText).toBe(HOME);
  expect((await svc().get(id))!.activity[0]).toMatchObject({ type: "day_address_changed", data: { date: "2026-12-11", to: OFFICE } });
  expect(await svc().setDayAddress(id, "2026-12-11", null, owner)).toEqual({ ok: true, id });
  expect((await dayOf("2026-12-11")).addressText).toBeNull();
});

test("a day past its cut-off, or someone else's address, is refused", async () => {
  expect(await svc(LATER).setDayAddress(id, "2026-12-10", "cad_b", owner)).toEqual({ ok: false, code: "too_late" });
  expect(await svc().setDayAddress(id, "2026-12-11", "cad_nope", owner)).toEqual({ ok: false, code: "invalid" });
});

test("a new address for the whole order leaves the days already being cooked where they were", async () => {
  expect(await svc(LATER).setAddress(id, "cad_b", owner)).toEqual({ ok: true, id });
  expect((await dayOf("2026-12-10")).addressText).toBe(HOME);
  expect((await dayOf("2026-12-11")).addressText).toBeNull();
  expect((await svc().get(id))!.addressText).toBe(OFFICE);
});

test("a moved delivery keeps its own address", async () => {
  await svc().setDayAddress(id, "2026-12-11", "cad_b", owner);
  await svc().pauseDay(id, "2026-12-11", owner);
  expect((await dayOf("2026-12-16")).addressText).toBe(OFFICE);
});

test("an order can be flagged to look out for, noted again, and unflagged", async () => {
  expect(await svc().setLookout(id, { note: "Gate is locked" }, owner)).toEqual({ ok: true, id });
  expect((await svc().get(id))!.lookout).toEqual({ note: "Gate is locked", at: NOW, by: "Olive" });
  expect((await svc().list({ tab: "lookout", page: 1 } as never)).rows.map((r) => r.id)).toEqual([id]);
  expect((await svc().counts()).lookout).toBe(1);
  await svc().setLookout(id, null, owner);
  expect((await svc().get(id))!.lookout).toBeNull();
  expect((await svc().counts()).lookout).toBe(0);
});

const stopsOn = async (date: string) => (await createDispatchService(getDb(env), TEST_ORG, () => NOW).day(date)).routes.flatMap((r) => r.stops.map((s) => ({ area: r.area, address: s.address })));

test("a cooked day with typed text keeps it and takes no area from the new address", async () => {
  await env.DB.prepare("update orders set address_id = null, address_text = 'Typed flat 9' where id = ?").bind(id).run();
  await svc(LATER).setAddress(id, "cad_b", owner);
  expect(await stopsOn("2026-12-10")).toEqual([{ area: "No area", address: "Typed flat 9" }]);
});

test("the customer sees where a day sent elsewhere will go", async () => {
  await svc().setDayAddress(id, "2026-12-11", "cad_b", owner);
  const mine = (await myDeliveries(getDb(env), TEST_ORG, "cus_a", id, () => NOW))!.deliveries;
  expect(mine.find((d) => d.date === "2026-12-11")!.address).toBe(OFFICE);
  expect(mine.find((d) => d.date === "2026-12-12")).not.toHaveProperty("address");
});

test("someone who may not see customers gets no phone, email or address", async () => {
  await env.DB.prepare("update customers set email = 'asha@x.io' where id = 'cus_a'").run();
  await svc().setAddress(id, "cad_b", owner);
  await svc().setDayAddress(id, "2026-12-11", "cad_a", owner);
  const full = (await svc().get(id))!;
  const order = withoutContact(full);
  const sent = JSON.stringify([order, (await svc().activityPage(id, {}, false, true)).rows]);
  for (const secret of ["0501234567", "asha@x.io", "Villa 12", "Tower 1"]) expect(sent).not.toContain(secret);
  expect(order.deliveries.find((d) => d.date === "2026-12-11")!.addressId).toBe("cad_a");
  expect(order.activity.find((a) => a.type === "day_address_changed")!.data).toEqual({ date: "2026-12-11" });
  // Searching the log must not confirm a guessed address either.
  expect((await svc().activityPage(id, { q: "villa" }, false, true)).rows).toEqual([]);
  expect((await svc().activityPage(id, { q: "villa" })).rows.length).toBeGreaterThan(0);
});

test("the log search does not confirm a customer's email, but still finds staff by theirs", async () => {
  await env.DB.batch([
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_c', 'Asha', 'asha@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_o', ?, 'usr_o', 'owner', ?)").bind(TEST_ORG, NOW),
    env.DB.prepare("insert into order_activity (id, created_at, created_by, organization_id, order_id, type) values ('act_c', ?, 'usr_c', ?, ?, 'paused')").bind(NOW, TEST_ORG, id),
  ]);
  const found = async (q: string, hide: boolean) => (await svc().activityPage(id, { q }, false, hide)).rows.length;
  expect(await found("asha@x.io", false)).toBe(1);
  expect(await found("asha@x.io", true)).toBe(0);
  expect(await found("o@x.io", true)).toBeGreaterThan(0);
  await env.DB.prepare("delete from members where id = 'mem_o'").run();
});

test("removing a saved address sends its days still to be cooked back to the order's address", async () => {
  await svc().setDayAddress(id, "2026-12-11", "cad_b", owner);
  expect(await removeAddress(getDb(env), TEST_ORG, "cus_a", "usr_o", "cad_b", NOW)).toEqual({ ok: true });
  expect((await dayOf("2026-12-11")).addressText).toBeNull();
  expect(await stopsOn("2026-12-11")).toEqual([{ area: "Al Barsha", address: HOME }]);
});
