import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { generateKeyB64 } from "@foundry/commons/secret-box";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { datesFor, seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";

let current: unknown = null;
const host = vi.hoisted(() => ({ value: "app.tiffingrab.ca" }));
const logged = vi.hoisted(() => [] as unknown[]);
// Outside a Start request a server function cannot be called, so this runs its real handler directly.
vi.mock("@tanstack/react-start", async (original) => {
  const handler = (run: (ctx: { data: unknown }) => unknown) => (o?: { data: unknown }) => run({ data: o?.data });
  return { ...(await original<object>()), createServerFn: () => ({ handler, validator: () => ({ handler }) }) };
});
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));
vi.mock("@/lib/web/headers", () => ({ headers: async () => new Headers({ host: host.value }), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/payments/stripe.d1", () => ({ stripeRuntime: async () => null, stripeMethodAvailable: async () => false, customerStore: {}, clearStripeCustomer: async () => {} }));
vi.mock("@foundry/commons/logger", async (original) => {
  const write = (...a: unknown[]) => void logged.push(a);
  return { ...(await original<object>()), createLogger: () => ({ error: write, warn: write, info: write, debug: write }) };
});
vi.mock("../config.d1", async (original) => {
  const real = await original<typeof import("../config.d1")>();
  return { ...real, manageHref: vi.fn(real.manageHref) };
});

import { accountPageDataD1 } from "@/lib/account/account.page-data.d1";
import { NOW_2029, testDeps } from "@/lib/deliveries/__tests__/calendar-fixture";
import { loadCustomerDeliveriesD1, type CustomerPlanOutside } from "@/lib/deliveries/view/customer-plan.service.d1";
import { loadMyWhatsApp } from "@/src/lib/customer-pages.fns";
import { manageHref, saveService } from "../config.d1";
import { disconnectMyWhatsApp } from "../customer-actions";

const SECRETS = { accessToken: "EAAG-access-token", appSecret: "app-secret-value", verifyToken: "verify-token-value" };
const NUMBER = "16472449813";
const HREF = `https://wa.me/${NUMBER}?text=Manage%20my%20tiffins`;
const LINKED_PHONE = "16475550142";
const savedKey = process.env.INTEGRATIONS_ENCRYPTION_KEY;

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = generateKeyB64();
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ ...APP_DEFAULTS } as never).onConflictDoNothing();
});
afterAll(async () => {
  if (savedKey === undefined) delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
  else process.env.INTEGRATIONS_ENCRYPTION_KEY = savedKey;
  bindDbForTests(null);
  await h.close();
});

const turn = async (on: boolean) => {
  await h.db.update(s.app).set({ integrationsConfig: { whatsapp: { installed: true }, whatsappService: { installed: false, on } } } as never);
  await saveService(h.db, { e164: `+${NUMBER}`, phoneNumberId: "1065403", formId: "778899", ...SECRETS });
  const [row] = await h.db.select({ c: s.app.integrationsConfig }).from(s.app);
  const config = row!.c as { whatsappService: object };
  await h.db.update(s.app).set({ integrationsConfig: { ...config, whatsappService: { ...config.whatsappService, on } } } as never);
};
beforeEach(async () => {
  current = null;
  host.value = "app.tiffingrab.ca";
  logged.length = 0;
  vi.mocked(manageHref).mockClear();
  for (const t of [s.whatsappLinks, s.whatsappCodes]) await h.db.delete(t);
  await turn(true);
});

const linkOf = (userId: string) => ({ waUserId: `CA.${userId}`, userId, phone: LINKED_PHONE });
const connect = (userId: string) => h.db.insert(s.whatsappLinks).values(linkOf(userId) as never);
const signIn = (id: string, role = "user") => (current = { user: { id, role }, session: {} });
const linked = async () => (await h.db.select({ userId: s.whatsappLinks.userId }).from(s.whatsappLinks)).map((l) => l.userId);

/** A customer with a running plan. */
async function customer(planType: "tiffin" | "healthy" = "tiffin") {
  const m = await seedOrder(h.db, "active");
  await h.db.update(s.plans).set({ planType } as never).where(eq(s.plans.id, m.order.planId!));
  await h.db.insert(s.deliveries).values(datesFor(m.order, 5).map((d) => ({ ...d, status: "scheduled", tiffinUnits: 1 })) as never);
  return m;
}
type Customer = Awaited<ReturnType<typeof customer>>;
const account = (m: Customer, section = "contact", role = "user") => accountPageDataD1(h.db, m.user as never, role as never, section, null);
const outside = (orgId: string): CustomerPlanOutside => ({
  orders: {
    deps: testDeps(),
    app: async () => ({ timezone: "UTC", cutoffHour: 17, minTiffinsPerWeek: 1, maxTiffinsPerWeek: 7 }),
    start: { foodCategory: async () => "tiffin", startDateFor: async (_d, o) => o.startDate, assertStartable: async () => {}, scheduleDeliveries: async () => {}, flag: async () => {} },
    award: async () => {},
    now: NOW_2029,
  },
  orgId,
  stripeRuntimeUp: async () => false,
  now: Date.UTC(2026, 11, 22, 16, 0, 0),
});
const deliveries = (m: Customer) => loadCustomerDeliveriesD1(h.db, outside(m.org.id), m.user.id, {});

/** The settings, the WhatsApp ID and the linked phone. The number inside the link itself is public. */
const PRIVATE = [...Object.values(SECRETS), "1065403", "778899", "CA.", LINKED_PHONE, "whatsappService"];
const expectNothingPrivate = (data: unknown) => {
  for (const hidden of PRIVATE) expect(JSON.stringify(data)).not.toContain(hidden);
};

describe("disconnectMyWhatsApp", () => {
  it("removes only the signed-in customer's link, and the codes still waiting for them", async () => {
    const [a, b] = [await customer(), await customer()];
    await connect(a.user.id);
    await connect(b.user.id);
    const code = (userId: string, waUserId: string) => ({ waUserId, userId, waitingFor: "code", expiresAt: Date.now() + 600_000 });
    await h.db.insert(s.whatsappCodes).values([code(a.user.id, "CA.other"), code(b.user.id, "CA.third")] as never);
    signIn(a.user.id);
    expect(await disconnectMyWhatsApp()).toEqual({ ok: true });
    expect(await linked()).toEqual([b.user.id]);
    expect((await h.db.select().from(s.whatsappCodes)).map((c) => c.userId)).toEqual([b.user.id]);
  });

  it("ignores anything sent along: it takes no input", async () => {
    const [a, b] = [await customer(), await customer()];
    await connect(b.user.id);
    signIn(a.user.id);
    await (disconnectMyWhatsApp as (x: unknown) => Promise<unknown>)({ userId: b.user.id });
    expect(await linked()).toEqual([b.user.id]);
  });

  it("is fine when called again, or with no link at all", async () => {
    const [a, b, c] = [await customer(), await customer(), await customer()];
    await connect(a.user.id);
    await connect(b.user.id);
    signIn(a.user.id);
    expect(await disconnectMyWhatsApp()).toEqual({ ok: true });
    expect(await disconnectMyWhatsApp()).toEqual({ ok: true });
    signIn(c.user.id);
    expect(await disconnectMyWhatsApp()).toEqual({ ok: true });
    expect(await linked()).toEqual([b.user.id]);
  });

  it("refuses when signed out, and changes nothing", async () => {
    const a = await customer();
    await connect(a.user.id);
    expect(await disconnectMyWhatsApp()).toHaveProperty("error");
    expect(await linked()).toEqual([a.user.id]);
  });
});

describe("the account page", () => {
  it("sends the link and whether WhatsApp is connected, and nothing else", async () => {
    const m = await customer();
    expect((await account(m)).whatsapp).toEqual({ href: HREF, connected: false });
    await connect(m.user.id);
    const data = await account(m);
    expect(data.whatsapp).toEqual({ href: HREF, connected: true });
    expectNothingPrivate(data);
  });

  it("does not take someone else's link for this customer's", async () => {
    const [a, b] = [await customer(), await customer()];
    await connect(b.user.id);
    expect((await account(a)).whatsapp).toEqual({ href: HREF, connected: false });
  });

  it("hides the link while the switch is off, and still says connected", async () => {
    await turn(false);
    const m = await customer();
    await connect(m.user.id);
    expect((await account(m)).whatsapp).toEqual({ href: null, connected: true });
  });

  it("has no link on HealthGrab, and still says connected", async () => {
    const m = await customer("healthy");
    await connect(m.user.id);
    host.value = "health.tiffingrab.ca";
    expect((await account(m)).whatsapp).toEqual({ href: null, connected: true });
  });

  it("reads it only for a customer's Phone section", async () => {
    const m = await customer();
    expect((await account(m, "profile")).whatsapp).toBeNull();
    expect((await account(m, "contact", "admin")).whatsapp).toBeNull();
    expect(manageHref).not.toHaveBeenCalled();
  });

  it("still opens when the read fails, and logs the failure by name only", async () => {
    const m = await customer();
    vi.mocked(manageHref).mockRejectedValueOnce(new TypeError(`params: ${LINKED_PHONE}`));
    const data = await account(m);
    expect(data.whatsapp).toBeNull();
    expect(data.user.email).toBe(m.user.email);
    expect(JSON.stringify(logged)).toContain("TypeError");
    expect(inspect(logged, { depth: null })).not.toContain(LINKED_PHONE);
  });
});

describe("the card's own read", () => {
  it("sends the signed-in customer only the link and whether WhatsApp is connected", async () => {
    const [a, b] = [await customer(), await customer()];
    await connect(a.user.id);
    signIn(a.user.id);
    expect(await loadMyWhatsApp()).toEqual({ href: HREF, connected: true });
    signIn(b.user.id);
    expect(await loadMyWhatsApp()).toEqual({ href: HREF, connected: false });
  });

  it("sends nothing to staff or to someone signed out", async () => {
    const m = await customer();
    await connect(m.user.id);
    for (const [who, to] of [[null, "/login"], [{ user: { id: m.user.id, role: "admin" }, session: {} }, "/dashboard"]] as const) {
      current = who;
      await expect(loadMyWhatsApp()).rejects.toMatchObject({ options: { href: to } });
    }
    expect(manageHref).not.toHaveBeenCalled();
  });
});

describe("the deliveries page", () => {
  it("sends the link beside a TiffinGrab plan, and nothing else", async () => {
    const m = await customer();
    await connect(m.user.id);
    const data = await deliveries(m);
    expect(data).toMatchObject({ kind: "plan", whatsapp: { href: HREF } });
    expectNothingPrivate(data);
  });

  it("has no link while the switch is off, or beside a HealthGrab plan", async () => {
    expect(await deliveries(await customer("healthy"))).toMatchObject({ kind: "plan", whatsapp: { href: null } });
    expect(manageHref).not.toHaveBeenCalled();
    await turn(false);
    expect(await deliveries(await customer())).toMatchObject({ kind: "plan", whatsapp: { href: null } });
  });

  it("does not read it without a plan", async () => {
    const m = await seedOrder(h.db, "cancelled");
    expect((await deliveries(m as Customer)).kind).toBe("none");
    expect(manageHref).not.toHaveBeenCalled();
  });

  it("still opens when the read fails, and logs the failure by name only", async () => {
    const m = await customer();
    vi.mocked(manageHref).mockRejectedValueOnce(new TypeError(`params: ${LINKED_PHONE}`));
    expect(await deliveries(m)).toMatchObject({ kind: "plan", whatsapp: { href: null } });
    expect(JSON.stringify(logged)).toContain("TypeError");
    expect(inspect(logged, { depth: null })).not.toContain(LINKED_PHONE);
  });
});
