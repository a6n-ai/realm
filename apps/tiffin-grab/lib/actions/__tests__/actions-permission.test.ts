// @vitest-db
// Every "use server" export, called with no session and as a customer. These are the functions a bridged call (or a
// Next server action) runs, so a refusal here is a refusal at the endpoint. Needs the disposable database with the
// e2e logins (pnpm test:db:setup).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSync } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
// The owner's own action that asks for a permission only when staff call it; the stranger tests still cover it.
const OWNER_OR_STAFF = new Set(["lib/deliveries/customer-actions.ts#saveDeliveryMeals"]);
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
  if (a.key === "lib/deliveries/customer-actions.ts#saveDeliveryMeals") return [ids.delivery, [{ dishPublicId: "x", quantity: 1 }]];
  if (a.key === "lib/checkout/actions.ts#payCheckout") return [{ paymentMethodId: "stripe" }];
  if (a.key === "lib/support/customer-actions.ts#createTicket") {
    const form = new FormData();
    for (const [k, v] of Object.entries({ subject: "x", body: "x", category: ticketPair.category, subcategory: ticketPair.subcategory })) form.set(k, v);
    return [form];
  }
  return a.params.map((p) => {
    if (p.includes("FormData")) return filledForm();
    if (/ticketId/i.test(p)) return ids.ticket;
    if (/delivery(Public)?Id/i.test(p)) return ids.delivery;
    if (/payment(Public)?Id/i.test(p)) return ids.payment;
    if (/order(Public)?Id/i.test(p)) return ids.order;
    return "x_none";
  });
}
const ticketPair = { category: "", subcategory: "" };
const image = readFileSync("e2e/fixtures/payment-proof.png");
/** A filled form: an action that stores before it checks leaves files behind. */
function filledForm() {
  const form = new FormData();
  for (const [k, v] of Object.entries({ body: "x", reference: "x", subject: "x" })) form.set(k, v);
  for (const k of ["attachment", "attachment_thumb", "proof", "proof_thumb", "file", "thumb"]) form.set(k, new File([image], `${k}.png`, { type: "image/png" }));
  return form;
}

type Fn = { type: string; start: number; end: number; id?: { name: string } | null; params: { start: number; end: number }[]; body: { start: number; end: number } };
type Node = { directive?: string; declaration?: Fn | null };

const actions = execFileSync("git", ["ls-files"], { encoding: "utf8" })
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

// Another customer, to aim at the first one's records.
const other = { email: "permissions-other@example.com", password: "Customer123!", name: "Other Customer" };
let ownerId = 0n;

/** Everything of the first customer that no stranger may change, and every stored file under their ticket or payment. */
async function victimState() {
  const { db } = await import("@/db/client");
  const { sql } = await import("drizzle-orm");
  const rows = await db.execute(sql`select
    (select json_agg(o order by o.id)::text from orders o where o.user_id = ${ownerId}) as orders,
    (select json_agg(d order by d.id)::text from deliveries d where d.order_id in (select id from orders where user_id = ${ownerId})) as deliveries,
    (select json_agg(p order by p.id)::text from payments p where p.order_id in (select id from orders where user_id = ${ownerId})) as payments,
    (select json_agg(t order by t.id)::text from tickets t where t.raised_by = ${ownerId}) as tickets,
    (select count(*)::text from ticket_messages m where m.ticket_id in (select id from tickets where raised_by = ${ownerId})) as messages,
    (select (row_to_json(u)::jsonb - 'updated_at')::text from users u where u.id = ${ownerId}) as profile,
    (select json_agg(a order by a.id)::text from customer_addresses a where a.user_id = ${ownerId}) as addresses,
    (select count(*)::text from files_file_system f where f.path like ${`%${ids.ticket}%`} or f.path like ${`%${ids.payment}%`}) as files`);
  return (rows as unknown as Record<string, string | null>[])[0]!;
}

async function storedFiles() {
  const { db } = await import("@/db/client");
  const { sql } = await import("drizzle-orm");
  return ((await db.execute(sql`select count(*)::text as n from files_file_system`)) as unknown as { n: string }[])[0]!.n;
}

const customer = { email: process.env.E2E_CUSTOMER_EMAIL ?? "customer@tiffingrab.ca", password: process.env.E2E_CUSTOMER_PASSWORD ?? "Customer123!" };
async function signInCustomer(who: { email: string; password: string } = customer) {
  const { auth } = await import("@/lib/auth");
  const res = await auth.api.signInEmail({ body: { email: who.email, password: who.password }, headers: new Headers({ host: "localhost:3000" }), asResponse: true });
  session.cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

async function createLogin(who: { email: string; password: string; name: string }) {
  const { auth } = await import("@/lib/auth");
  const context = await auth.$context;
  const create = context.internalAdapter.createUser as unknown as (data: Record<string, unknown>) => Promise<{ id: string }>;
  const created = await create.call(context.internalAdapter, { email: who.email, name: who.name, emailVerified: true, role: "user", status: "active", passwordSet: true });
  await context.internalAdapter.linkAccount({ userId: created.id, providerId: "credential", accountId: created.id, password: await context.password.hash(who.password) });
}

// Other db files blank these tables, and expect them blank, so this one brings its own rows and removes them.
async function reset() {
  const { db } = await import("@/db/client");
  const { deliveries, ledgerEntries, orders, payments, ticketMessages, tickets } = await import("@/db/schema");
  const { deleteNonSystemUsers } = await import("@/db/test-helpers");
  for (const table of [ticketMessages, tickets, deliveries, ledgerEntries, payments, orders]) await db.delete(table);
  await deleteNonSystemUsers();
}

describe("server actions refuse callers they are not for", () => {
  beforeAll(async () => {
    const { db } = await import("@/db/client");
    const { deliveries, orders, payments, users } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    const { loadCatalogSnapshot } = await import("@/lib/catalog/load");
    const { createOrder } = await import("@/lib/orders/create-order");
    const { e2ePlanStart } = await import("@/db/test-dates");
    await reset();
    await createLogin({ ...customer, name: "QA Customer" });
    await createLogin(other);
    const snap = await loadCatalogSnapshot();
    const size = snap.mealSizes.find((m) => !m.trial && !m.custom)!;
    await createOrder({
      planKey: size.planKey,
      selections: { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: e2ePlanStart() },
      contact: { email: customer.email, fullName: "QA Customer", phone: "+16475550001", addressLine: "1 Test St", city: "Toronto", postalCode: "M5V 2T6" },
    });
    const order = (await db.select({ id: orders.id, publicId: orders.publicId }).from(orders).innerJoin(users, eq(users.id, orders.userId)).where(eq(users.email, customer.email)).limit(1))[0]!;
    ids.order = order.publicId;
    ownerId = (await db.select({ id: users.id }).from(users).where(eq(users.email, customer.email)).limit(1))[0]!.id;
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
  afterAll(reset);

  it("has real records to aim at", () => {
    for (const [name, id] of Object.entries(ids)) expect(id, name).not.toBe("");
  });

  it("no session: every action that is not public refuses, and stores or changes nothing", async () => {
    session.cookie = "";
    const before = [await victimState(), await storedFiles()];
    expect(await ran(actions.filter((a) => !(a.key in PUBLIC_ACTIONS)))).toEqual([]);
    expect([await victimState(), await storedFiles()]).toEqual(before);
  }, 300_000);

  // The likeliest hole: signed in, but aiming at someone else's records. Their own records may change; the victim's may not.
  it("another signed-in customer cannot change or read the first customer's records", async () => {
    await signInCustomer(other);
    const { getSession } = await import("@/lib/auth/session");
    expect((await getSession())?.user.email).toBe(other.email);
    const touched: string[] = [];
    for (const a of actions.filter((x) => !(x.key in PUBLIC_ACTIONS))) {
      const before = await victimState();
      const got = await outcome(a);
      const after = await victimState();
      const changed = Object.keys(before).filter((k) => before[k] !== after[k]);
      if (changed.length) touched.push(`${a.key}: changed ${changed.join(", ")}`);
      if (JSON.stringify(got.value ?? "", (_k, v) => (typeof v === "bigint" ? String(v) : v)).includes(customer.email)) touched.push(`${a.key}: answered with the other customer's email`);
      // Some actions end the session (sign-in checks, account deletion of the caller): sign back in.
      if (!(await getSession())?.user) await signInCustomer(other);
    }
    session.cookie = "";
    expect(touched).toEqual([]);
  }, 600_000);

  describe("a signed-in customer", () => {
    beforeAll(() => signInCustomer());

    it("is really signed in", async () => {
      const { getSession } = await import("@/lib/auth/session");
      expect((await getSession())?.user.email).toBeTruthy();
    });

    it("is refused by every staff action", async () => {
      const staff = actions.filter((a) => STAFF_GUARDS.test(a.source) && !OWNER_OR_STAFF.has(a.key));
      expect(staff.length).toBeGreaterThan(150);
      expect(await ran(staff)).toEqual([]);
    }, 300_000);
  });
});

