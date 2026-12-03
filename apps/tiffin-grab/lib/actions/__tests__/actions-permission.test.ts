// @vitest-db
// Every "use server" export, called with no session and as a customer. These are the functions a bridged call (or a
// Next server action) runs, so a refusal here is a refusal at the endpoint. Needs the disposable database with the
// e2e logins (pnpm test:db:setup).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSync } from "vite";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PUBLIC_ACTIONS } from "../action-access";

const session = vi.hoisted(() => ({ cookie: "" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(session.cookie ? { cookie: session.cookie, host: "localhost:3000" } : { host: "localhost:3000" }),
  cookies: async () => {
    const jar = new Map(session.cookie.split("; ").filter(Boolean).map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
    return { get: (n: string) => (jar.has(n) ? { name: n, value: jar.get(n)! } : undefined), getAll: () => [...jar].map(([name, value]) => ({ name, value })), has: (n: string) => jar.has(n), set: () => {}, delete: () => {} };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, refresh: () => {}, unstable_cache: <T>(fn: T) => fn, cacheTag: () => {}, cacheLife: () => {} }));
vi.mock("next/navigation", () => {
  const thrower = (name: string) => () => {
    throw new Error(name);
  };
  return { redirect: thrower("NEXT_REDIRECT"), permanentRedirect: thrower("NEXT_REDIRECT"), forbidden: thrower("NEXT_FORBIDDEN"), unauthorized: thrower("NEXT_UNAUTHORIZED"), notFound: thrower("NEXT_NOT_FOUND") };
});

const STAFF_GUARDS = /\b(staffAction|orderAction|requirePermission|requirePagePermission|requirePermissionIn)\s*(<[^>]*>)?\(/;
// "not found" counts: the id arguments below name real records, and an owner check answers a stranger that way.
const REFUSAL = /unauthor|forbidden|session|sign(ed)? ?in|log ?in|permission|not allowed|not found|NEXT_REDIRECT|NEXT_FORBIDDEN|NEXT_UNAUTHORIZED/i;
// Actions whose answer to a stranger is a quiet nothing rather than an error.
const QUIET: Record<string, unknown> = {
  "app/(customer)/me/review-nudge-actions.ts#markReviewNudgeDone": undefined,
  "lib/services/section-seen.actions.ts#markReadAction": undefined,
  "lib/services/section-seen.actions.ts#markAllReadAction": undefined,
  "lib/services/filter-usage.actions.ts#recordFilterUseAction": undefined,
  "lib/services/filter-usage.actions.ts#filterRecommendationsAction": [],
  "lib/payments/pay-actions.ts#newCustomerSession": null,
  "lib/payments/pay-actions.ts#confirmReturn": { ok: true, paid: false },
  "app/(auth)/login/actions.ts#verifyPinAction": { ok: false, forcePassword: true },
  "app/(dashboard)/dashboard/search-actions.ts#globalSearch": { orders: [], customers: [], inquiries: [], tickets: [] },
  "lib/wizard/actions.ts#checkExistingAccount": { status: "new" },
  "lib/wizard/actions.ts#createCheckoutAccount": { status: "invalid" },
};
// These two hide the reason from the caller (a thrown plain Error is answered with a generic message).
const MASKED = new Set(["lib/payments/pay-actions.ts#submitCardPayment", "lib/payments/pay-actions.ts#abandonCard"]);
// Refuse a stranger for a different, equally final reason (a bad or missing token, no captcha).
const OTHER_REFUSAL: Record<string, RegExp> = {
  "app/(auth)/accept-invitation/actions.ts#acceptInvitationAction": /./,
  "app/(public)/resubscribe/actions.ts#confirmResubscribe": /invalid/i,
  "lib/auth/organization-actions.ts#switchActiveOrganization": /./,
  "lib/landing/contact-actions.ts#createWebsiteInquiry": /./,
};

// Real records of the e2e customer, so a missing owner check would act on them instead of answering "not found".
const ids = { order: "", delivery: "", payment: "", ticket: "" };
function argsFor(a: Action): unknown[] {
  if (a.key === "lib/menu/meal-actions.ts#saveMyMealSelections") return [{ orderId: ids.order, picks: [{ menuWeekId: "x", dayOfWeek: "mon", slot: "sabzi", dishId: "x", personIndex: 1 }] }];
  if (a.key === "lib/checkout/actions.ts#payCheckout") return [{ paymentMethodId: "stripe" }];
  if (a.key === "lib/support/customer-actions.ts#createTicket") {
    const form = new FormData();
    for (const [k, v] of Object.entries({ subject: "x", body: "x", category: ticketPair.category, subcategory: ticketPair.subcategory })) form.set(k, v);
    return [form];
  }
  return a.params.map((p) => {
    if (p.includes("FormData")) return new FormData();
    if (/ticketId/i.test(p)) return ids.ticket;
    if (/delivery(Public)?Id/i.test(p)) return ids.delivery;
    if (/payment(Public)?Id/i.test(p)) return ids.payment;
    if (/order(Public)?Id/i.test(p)) return ids.order;
    return "x_none";
  });
}
const ticketPair = { category: "", subcategory: "" };

type Fn = { type: string; start: number; end: number; id?: { name: string } | null; params: { start: number; end: number }[]; body: { start: number; end: number } };
type Node = { directive?: string; declaration?: Fn | null };

const actions = execFileSync("git", ["ls-files", "app", "lib"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f))
  .flatMap((file) => {
    const code = readFileSync(file, "utf8");
    if (!code.includes("use server")) return [];
    const body = parseSync(file, code).program.body as unknown as Node[];
    if (body[0]?.directive !== "use server") return [];
    return body.flatMap((n) => {
      const d = n.declaration;
      if (d?.type !== "FunctionDeclaration") return [];
      return [{ file, name: d.id!.name, key: `${file}#${d.id!.name}`, params: d.params.map((p) => code.slice(p.start, p.end)), source: code.slice(d.body.start, d.body.end) }];
    });
  });

type Action = (typeof actions)[number];

async function outcome(a: Action): Promise<{ value?: unknown; refusal?: string }> {
  const mod = (await import(/* @vite-ignore */ resolve(a.file))) as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const args = argsFor(a);
  try {
    const value = await mod[a.name]!(...args);
    const answer = value as { error?: unknown; ok?: unknown; message?: unknown } | null | undefined;
    const error = answer?.error ?? (answer?.ok === false ? answer.message : undefined);
    return { value, refusal: typeof error === "string" ? error : typeof value === "string" ? value : undefined };
  } catch (e) {
    return { refusal: `${(e as Error).name} ${(e as Error).message}` };
  }
}

async function ran(list: Action[]) {
  const through: string[] = [];
  for (const a of list) {
    const got = await outcome(a);
    if (a.key in QUIET) {
      if (JSON.stringify(got.value) !== JSON.stringify(QUIET[a.key])) through.push(`${a.key}: answered ${JSON.stringify(got).slice(0, 160)}`);
      continue;
    }
    if (MASKED.has(a.key) && got.refusal) continue;
    const wanted = OTHER_REFUSAL[a.key] ?? REFUSAL;
    if (!got.refusal || !(wanted.test(got.refusal) || REFUSAL.test(got.refusal))) through.push(`${a.key}: ${JSON.stringify(got).slice(0, 160)}`);
  }
  return through;
}

const customer = { email: process.env.E2E_CUSTOMER_EMAIL ?? "customer@tiffingrab.ca", password: process.env.E2E_CUSTOMER_PASSWORD ?? "Customer123!" };
async function signInCustomer() {
  const { auth } = await import("@/lib/auth");
  const res = await auth.api.signInEmail({ body: customer, headers: new Headers({ host: "localhost:3000" }), asResponse: true });
  session.cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

describe("server actions refuse callers they are not for", () => {
  beforeAll(async () => {
    const { db } = await import("@/db/client");
    const { deliveries, orders, payments, users } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const mine = async () => (await db.select({ id: orders.id, publicId: orders.publicId }).from(orders).innerJoin(users, eq(users.id, orders.userId)).where(eq(users.email, customer.email)).limit(1))[0];
    if (!(await mine())) {
      const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
      const { createOrder } = await import("@/lib/orders/create-order");
      const { e2ePlanStart } = await import("@/db/test-dates");
      const snap = await loadCatalogSnapshot();
      const size = snap.mealSizes.find((m) => !m.trial && !m.custom)!;
      await createOrder({
        planKey: size.planKey,
        selections: { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: e2ePlanStart() },
        contact: { email: customer.email, fullName: "QA Customer", phone: "+16475550001", addressLine: "1 Test St", city: "Toronto", postalCode: "M5V 2T6" },
      });
    }
    const order = (await mine())!;
    ids.order = order.publicId;
    ids.delivery = (await db.select({ publicId: deliveries.publicId }).from(deliveries).where(eq(deliveries.orderId, order.id)).limit(1))[0]!.publicId;
    ids.payment = (await db.select({ publicId: payments.publicId }).from(payments).where(eq(payments.orderId, order.id)).limit(1))[0]?.publicId ?? "";
    const taxonomy = await import("@/lib/support/ticket-taxonomy");
    ticketPair.category = Object.keys(taxonomy.SUBCATEGORIES)[0]!;
    ticketPair.subcategory = (taxonomy.SUBCATEGORIES as Record<string, readonly (string | { value: string })[]>)[ticketPair.category]!.map((v) => (typeof v === "string" ? v : v.value))[0]!;
    await signInCustomer();
    const { ticketsService } = await import("@/lib/support/tickets.service");
    ids.ticket = (await ticketsService.create({ subject: "permission test", body: "x", category: ticketPair.category as never, subcategory: ticketPair.subcategory })).publicId;
    session.cookie = "";
  }, 120_000);

  it("has real records to aim at", () => {
    for (const [name, id] of Object.entries(ids)) expect(id, name).not.toBe("");
  });

  it("no session: every action that is not public refuses", async () => {
    session.cookie = "";
    expect(await ran(actions.filter((a) => !(a.key in PUBLIC_ACTIONS)))).toEqual([]);
  }, 300_000);

  describe("a signed-in customer", () => {
    beforeAll(signInCustomer);

    it("is really signed in", async () => {
      const { getSession } = await import("@/lib/auth/session");
      expect((await getSession())?.user.email).toBeTruthy();
    });

    it("is refused by every staff action", async () => {
      const staff = actions.filter((a) => STAFF_GUARDS.test(a.source));
      expect(staff.length).toBeGreaterThan(150);
      expect(await ran(staff)).toEqual([]);
    }, 300_000);
  });
});

