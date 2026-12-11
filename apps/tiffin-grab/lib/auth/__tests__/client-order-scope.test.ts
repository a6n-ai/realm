// @vitest-db
// One real order in the default client; the admin of another client calls every order read and change.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { nextWeekday } from "@foundry/commons";

const ctx = vi.hoisted(() => ({ session: null as unknown, main: "" }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ctx.session }));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: async () => ctx.main }));
vi.mock("@/lib/web/cache", () => ({ revalidatePath: () => {} }));
// The seeded catalog has no cost data; the kitchen's cost is the default client's business either way.
vi.mock("@/lib/pricing/meal-cost", async (orig) => ({ ...(await orig<object>()), loadOrderCosting: async () => ({ cost: 4000, floor: 4000, targetMarginPct: 30, minMarginPct: 10 }) }));
vi.mock("@foundry/places", async (orig) => ({ ...(await orig<object>()), resolveAndPersist: async () => null }));

const { db } = await import("@/db/client");
const { users, organization, member, orders, deliveries, payments, ledgerEntries, orderActivities, subscriptionPauses } = await import("@/db/schema");
const { getDefaultOrgId } = await import("@/lib/services/organizations.service");
const { createOrder } = await import("@/lib/orders/create-order");
const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
const { ordersPageData } = await import("@/lib/orders/orders-list.page-data");
const { orderDetailData } = await import("@/lib/orders/order-detail.page-data");
const renewals = await import("@/lib/renewals/renewals.page-data");
const { parseRenewalsFilter } = await import("@/lib/renewals/filters");
const { GET: exportRenewals } = await import("@/app/api/renewals/export/route");
const { overviewPageData } = await import("@/lib/overview/overview.page-data");
const { globalSearch } = await import("@/app/(dashboard)/dashboard/search-actions");
const { loadActivation } = await import("@/lib/account/order-access");
const { customerOrderContext, previewPrice } = await import("@/app/(dashboard)/dashboard/_order/actions");
const { invitation, ownerPool } = await import("@/db/schema");
const { activeStaffPool } = await import("@/lib/staff/default-owner");
const { poolFor, resetPoolCache } = await import("@/lib/staff/owner-pool.service");
const { resolveAssignableOwner } = await import("@/lib/staff/reassign");
const { listAssignableStaff } = await import("@/lib/staff/assignable-staff");
const { invalidateAssignableStaff } = await import("@/lib/staff/staff-cache");
const { estimatePrefill, renewPrefill } = await import("@/app/(dashboard)/dashboard/_order/estimate-actions");
const { quoteOrderAddonsAction } = await import("@/app/(dashboard)/dashboard/orders/[id]/actions");
const mine = await import("@/lib/deliveries/customer-actions");
const { loadPickGrid } = await import("@/lib/menu/pick-grid-actions");

const mark = `Zzcross${Date.now()}`;
const PHONE = "+16475550877";
const EMAIL = `${mark.toLowerCase()}@test.invalid`;
const STAFF_NAME = `${mark}-mainstaff`;

let main = "";
let other = "";
let customerPublicId = "";
let order: typeof orders.$inferSelect;
let ownOrder: typeof orders.$inferSelect;
let extra: typeof orders.$inferSelect | undefined;
let delivery: { id: bigint; publicId: string; deliveryDate: string; status: string };
const sessions: Record<"main" | "other", unknown> = { main: null, other: null };
const staffIds: bigint[] = [];

const as = (who: keyof typeof sessions) => (ctx.session = sessions[who]);
const text = (value: unknown) => JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? String(v) : v)) ?? "";
/** Anything that names the default client's customer, order or staff. */
const leaks = (value: unknown) => [mark, PHONE, EMAIL, order.publicId, order.deploymentId].filter((s) => text(value).includes(s));

async function staff(organizationId: string, name: string) {
  const email = `${name.toLowerCase()}-${mark.toLowerCase()}@staff.invalid`;
  const [u] = await db.insert(users).values({ email, name, role: "admin", createdAt: Date.now() }).returning();
  staffIds.push(u!.id);
  await db.insert(member).values({ organizationId, userId: u!.id, role: "admin" });
  return { user: { id: u!.publicId, email, role: "admin", platformRole: null }, session: { activeOrganizationId: organizationId } };
}

// createOrder puts every order under the default client, so another client's order is moved after it is placed. Its owner
// is cleared too: the default one would be picked from all staff.
async function placeOrder(organizationId: string, email: string, phone: string, fullName: string) {
  const snap = await loadCatalogSnapshot();
  const { publicId } = await createOrder({
    planKey: snap.plans[0].key,
    selections: {
      mealSizeId: snap.mealSizes[0].publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"],
      includeSaturday: false, includeSunday: false, durationWeeks: 1,
      startDate: nextWeekday(new Date(Date.now() + 2 * 864e5)).toISOString().slice(0, 10),
    },
    contact: { email, fullName, phone, addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
  });
  const [row] = await db.update(orders).set({ organizationId, currentOwner: null }).where(eq(orders.publicId, publicId)).returning();
  return row!;
}

beforeAll(async () => {
  main = (await getDefaultOrgId())!;
  ctx.main = main;
  [{ id: other }] = await db.insert(organization).values({ name: "Other client", clientCode: mark }).returning({ id: organization.id });
  sessions.main = await staff(main, STAFF_NAME);
  sessions.other = await staff(other, "Otherstaff");

  order = await placeOrder(main, EMAIL, PHONE, `${mark} Customer`);
  ownOrder = await placeOrder(other, "own-client@test.invalid", "+16475550878", "Own Client Customer");
  [delivery] = (await db.select().from(deliveries).where(eq(deliveries.orderId, order.id))) as (typeof delivery)[];
  const [customer] = await db.select({ publicId: users.publicId }).from(users).where(eq(users.id, order.userId!));
  customerPublicId = customer!.publicId;
});

afterAll(async () => {
  const placed = [order.id, ownOrder.id, ...(extra ? [extra.id] : [])];
  await db.delete(subscriptionPauses).where(inArray(subscriptionPauses.orderId, placed));
  await db.delete(deliveries).where(inArray(deliveries.orderId, placed));
  await db.delete(ledgerEntries).where(inArray(ledgerEntries.orderId, placed));
  await db.delete(orderActivities).where(inArray(orderActivities.orderId, placed));
  await db.delete(payments).where(inArray(payments.orderId, placed));
  await db.delete(orders).where(inArray(orders.id, placed));
  await db.delete(member).where(inArray(member.userId, staffIds));
  await db.delete(users).where(inArray(users.id, [...staffIds, order.userId!, ownOrder.userId!, ...(extra ? [extra.userId!] : [])]));
  await db.delete(organization).where(eq(organization.id, other));
});

const SEARCHES: Record<string, string>[] = [{}, { view: "missed" }, { view: "free" }, { q: "Zzcross" }];

/** Every order read a staff member can reach with order:read. Each returns what the browser would get. */
const READS: Record<string, () => Promise<unknown>> = {
  "orders page": async () => Promise.all(SEARCHES.map((s) => ordersPageData(s))),
  "renewals desk": async () => {
    const f = parseRenewalsFilter({ ending: "off", q: mark });
    return [await renewals.renewalsFrame({}), await renewals.renewalCounts(f), await renewals.renewalPlanList(f, 1, 25), await renewals.renewedCustomerList(f, 1, 25)];
  },
  "renewals customer": async () => renewals.renewalCustomerPageData(customerPublicId),
  "renewals export": async () => (await exportRenewals(new Request("http://localhost/api/renewals/export?ending=off"))).arrayBuffer().then((b) => Buffer.from(b).toString("latin1")),
  overview: async () => {
    const page = await overviewPageData(ctx.session as never, {});
    return page.state === "ok" ? Promise.all(Object.values(page.sections)) : page;
  },
  search: async () => globalSearch(mark),
  "activate page": async () => loadActivation(order.deploymentId, ctx.session as never),
  "order form lookup": async () => customerOrderContext(EMAIL, PHONE),
};

describe("another client's admin cannot read the default client's order", () => {
  it.each(Object.keys(READS))("%s", async (name) => {
    as("other");
    expect(leaks(await READS[name]!())).toEqual([]);
  });

  it("order page reads as missing", async () => {
    as("other");
    expect(await orderDetailData(order.publicId, {})).toBeNull();
  });

  it("prefill and quote are refused", async () => {
    as("other");
    expect(await estimatePrefill(order.publicId)).toHaveProperty("error");
    expect(await renewPrefill(customerPublicId)).toHaveProperty("error");
    expect(await quoteOrderAddonsAction(order.publicId, [], "x")).toHaveProperty("error");
  });

  it("the owner filter does not list the default client's staff", async () => {
    as("other");
    expect(text(await ordersPageData({}))).not.toContain(STAFF_NAME);
  });

  it("sees its own client's order", async () => {
    as("other");
    expect(text(await ordersPageData({}))).toContain(ownOrder.publicId);
    expect(await orderDetailData(ownOrder.publicId, {})).not.toBeNull();
  });

  it("the control: the default client's admin does see it", async () => {
    as("main");
    expect(leaks(await ordersPageData({ q: "Zzcross" }))).not.toEqual([]);
    expect(leaks(await orderDetailData(order.publicId, {}))).not.toEqual([]);
  });
});

describe("what another client's admin must not learn", () => {
  it("not the kitchen's cost or margin", async () => {
    const snap = await loadCatalogSnapshot();
    const quote = () => previewPrice({
      planKey: snap.plans[0].key,
      selections: { mealSizeId: snap.mealSizes[0].publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: delivery.deliveryDate },
      contact: { email: "", fullName: "", phone: "", addressLine: "1 St", city: "Toronto", postalCode: "M5V 2T6" },
    });
    as("other");
    expect(await quote()).toMatchObject({ costing: null, costFloor: null, maxStaffDiscount: null });
    as("main");
    expect(await quote()).toMatchObject({ costFloor: 4000 });
  });

  it("not how many orders the default client takes", async () => {
    const figures = async () => {
      as("other");
      const page = await ordersPageData({});
      const overview = await overviewPageData(ctx.session as never, {});
      return { stats: page.stats, counts: page.counts, glance: overview.state === "ok" ? await overview.sections.glance : null };
    };
    const before = await figures();
    extra = await placeOrder(main, "second@test.invalid", "+16475550879", "Second Customer");
    expect(await figures()).toEqual(before);
  });
});

describe("who may be handed the default client's work", () => {
  let invitee = 0n;
  const publicId = async (id: bigint) => (await db.select({ publicId: users.publicId }).from(users).where(eq(users.id, id)))[0]!.publicId;

  beforeAll(async () => {
    // Invited to the other client and not yet accepted: no member row anywhere.
    const email = `invitee-${mark.toLowerCase()}@staff.invalid`;
    const [u] = await db.insert(users).values({ email, name: "Invitee", role: "admin", createdAt: Date.now() }).returning();
    invitee = u!.id;
    await db.insert(invitation).values({ organizationId: other, email, role: "admin", status: "pending", inviterId: staffIds[0]!, expiresAt: new Date(Date.now() + 864e5) });
    await db.insert(ownerPool).values([...staffIds, invitee].map((userId) => ({ entity: "order" as const, userId, weight: 1 })));
    await resetPoolCache();
    await invalidateAssignableStaff();
  });

  afterAll(async () => {
    await db.delete(ownerPool).where(inArray(ownerPool.userId, [...staffIds, invitee]));
    await db.delete(invitation).where(eq(invitation.organizationId, other));
    await db.delete(users).where(eq(users.id, invitee));
    await resetPoolCache();
    await invalidateAssignableStaff();
  });

  it.each([
    ["the configured pool", () => poolFor("order")],
    ["the all-staff fallback", () => activeStaffPool()],
  ])("%s holds its own staff only", async (_name, pool) => {
    as("main");
    const ids = (await pool()).map((m) => m.id);
    expect(ids).toContain(staffIds[0]);
    expect(ids).not.toContain(staffIds[1]);
    expect(ids).not.toContain(invitee);
  });

  it("the picker and a hand-over refuse the others", async () => {
    as("main");
    const [mainStaff, otherStaff] = [await publicId(staffIds[0]!), await publicId(staffIds[1]!)];
    const listed = (await listAssignableStaff()).map((s) => s.publicId);
    expect(listed).toContain(mainStaff);
    expect(listed).not.toContain(otherStaff);
    expect(listed).not.toContain(await publicId(invitee));
    await expect(resolveAssignableOwner(otherStaff)).rejects.toThrow();
    await expect(resolveAssignableOwner(mainStaff)).resolves.toMatchObject({ id: staffIds[0] });
  });
});

const CHANGES: Record<string, () => Promise<unknown>> = {
  "change address": () => mine.setMyDeliveryAddress(delivery.publicId, { newAddress: { fullName: "X", addressLine: "9 Elsewhere", city: "Toronto", postalCode: "M5V 2T6" } as never }),
  "meal pick grid": () => loadPickGrid(order.publicId, [delivery.deliveryDate]),
  "read pause days": () => mine.loadMyPauseDays(order.publicId),
  "pause days": () => mine.pauseMyDays(order.publicId, [delivery.deliveryDate]),
  "release days": () => mine.releaseMyDays(order.publicId, [delivery.deliveryDate]),
  reschedule: () => mine.rescheduleMyDelivery(delivery.publicId, "2030-01-07"),
  "save meals": () => mine.saveDeliveryMeals(delivery.publicId, []),
};

describe("another client's admin cannot change it", () => {
  it.each(Object.keys(CHANGES))("%s", async (name) => {
    as("other");
    const before = await db.select().from(deliveries).where(eq(deliveries.orderId, order.id));
    expect(await CHANGES[name]!()).toHaveProperty("error");
    expect(await db.select().from(deliveries).where(eq(deliveries.orderId, order.id))).toEqual(before);
  });
});
