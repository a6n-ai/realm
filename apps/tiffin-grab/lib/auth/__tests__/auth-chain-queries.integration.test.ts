// @vitest-db
// Counts the real Postgres round trips of each guard, as one GET server-function request makes them (request memo on).
// A fewer-queries change must lower a number here; a security check must never be what makes it lower.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({ cookie: "" }));
const holder = vi.hoisted(() => ({ request: undefined as unknown as Request, ctx: {} as object }));
vi.mock("@/lib/web/headers", () => ({
  headers: async () => new Headers({ cookie: browser.cookie, host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => holder.request,
  getRequestHeader: (name: string) => holder.request.headers.get(name) ?? undefined,
  setResponseStatus: () => {},
}));
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain, createServerOnlyFn: (fn: unknown) => fn };
});
vi.mock("@/lib/runtime/cloudflare-context", () => ({ getCloudflareContext: () => ({ env: {}, ctx: holder.ctx }) }));
vi.mock("@/lib/runtime/request-cache", async () => await import("../../../src/shims/request-cache"));
// Network edges, not auth.
vi.mock("@/lib/realtime/mint", () => ({ mintRealtimeTokens: async () => ({}) }));
vi.mock("@/lib/optimoroute/today-status", () => ({ getRouteLine: async () => null, getNextPushLine: async () => null }));

const { auth } = await import("@/lib/auth");
const { db } = await import("@/db/client");
const { member, organization, users } = await import("@/db/schema");
const { guard, staffSession, customerSession } = await import("../../../src/lib/guarded");
const { checkStaffGate, loadDashboardContext } = await import("../../../src/lib/dashboard-layout.fns");

type Query = PromiseLike<unknown> & { values?: () => Query };
type Unsafe = (query: string, ...rest: unknown[]) => Query;
const sql: string[] = [];
let inflight = 0;
let rounds = 0;
const pg = (globalThis as { __tiffinGrabPg?: { unsafe: Unsafe } }).__tiffinGrabPg!;
const unsafe = pg.unsafe.bind(pg);
// A round is a query that starts while none is in flight: parallel queries share one, serial ones add one each.
pg.unsafe = ((query: string, ...rest: unknown[]) => {
  sql.push(query);
  const q = unsafe(query, ...rest);
  const then = q.then.bind(q) as Query["then"];
  q.then = ((ok: ((v: unknown) => unknown) | undefined, bad: ((e: unknown) => unknown) | undefined) => {
    if (inflight++ === 0) rounds++;
    return then(
      (v) => {
        inflight--;
        return ok ? ok(v) : v;
      },
      (e) => {
        inflight--;
        if (bad) return bad(e);
        throw e;
      },
    );
  }) as Query["then"];
  return q;
}) as Unsafe;

const PASSWORD = "Chain-test-123!";

/** A real account, so the test does not lean on seeded logins another db test may have wiped. */
async function createUser(email: string, role: "member" | "user") {
  const context = await auth.$context;
  const create = context.internalAdapter.createUser as unknown as (data: Record<string, unknown>) => Promise<{ id: string }>;
  const { id } = await create.call(context.internalAdapter, { email, name: "Chain Test", emailVerified: true, role, status: "active", passwordSet: true });
  await context.internalAdapter.linkAccount({ userId: id, providerId: "credential", accountId: id, password: await context.password.hash(PASSWORD) });
  const [row] = await db.select({ id: users.id, publicId: users.publicId }).from(users).where(eq(users.email, email));
  return row!;
}

async function signIn(email: string, password: string) {
  const res = await auth.api.signInEmail({ body: { email, password }, headers: new Headers({ host: "localhost:3000" }), asResponse: true });
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

/** One GET server-function request: its own memo, its own queries. */
async function request(fn: () => Promise<unknown>) {
  holder.ctx = {};
  holder.request = new Request("http://localhost:3000/_serverFn/probe", { method: "GET", headers: { cookie: browser.cookie } });
  sql.length = 0;
  rounds = 0;
  await fn();
  return { queries: sql.length, rounds, sql: sql.map((q) => q.replace(/\s+/g, " ").slice(0, 200)) };
}

const asFn = (fn: unknown) => fn as () => Promise<unknown>;
const redirectOf = async (fn: () => Promise<unknown>) => {
  try {
    await request(fn);
  } catch (e) {
    return (e as { options?: { href?: string } }).options?.href ?? String(e);
  }
  return null;
};

describe("auth chain queries per GET server function", () => {
  const STAFF = "chain-count-staff@example.test";
  const CUSTOMER = "chain-count-customer@example.test";
  const publicIds: string[] = [];

  beforeAll(async () => {
    const [org] = await db.select({ id: organization.id }).from(organization).limit(1);
    const staff = await createUser(STAFF, "member");
    publicIds.push(staff.publicId, (await createUser(CUSTOMER, "user")).publicId);
    await db.insert(member).values({ organizationId: org!.id, userId: staff.id, role: "admin" });
    browser.cookie = await signIn(STAFF, PASSWORD);
    await request(() => staffSession()); // the first request may activate an org
  });
  afterAll(async () => {
    pg.unsafe = unsafe as Unsafe;
    for (const id of publicIds) await db.delete(users).where(eq(users.publicId, id));
  });

  it("staff", async () => {
    const out: Record<string, { queries: number; rounds: number }> = {};
    const measure = async (name: string, fn: () => Promise<unknown>) => {
      const { queries, rounds } = await request(fn);
      out[name] = { queries, rounds };
    };
    await measure("guard", () => guard({ order: ["read"] }));
    await measure("staffSession", () => staffSession());
    await measure("checkStaffGate", asFn(checkStaffGate));
    await measure("guard+staffSession", async () => {
      await guard({ order: ["read"] });
      await staffSession();
    });
    await measure("loadDashboardContext", asFn(loadDashboardContext));
    // The layout's own branches vary with the rows other db tests leave (settings, feed); before: 17 queries, 8 rounds.
    const { loadDashboardContext: layout, ...auth } = out;
    expect(layout!.rounds).toBeLessThanOrEqual(6);
    expect(layout!.queries).toBeLessThanOrEqual(18);
    expect(auth).toEqual({
      guard: { queries: 3, rounds: 3 },
      staffSession: { queries: 4, rounds: 3 },
      checkStaffGate: { queries: 4, rounds: 3 },
      "guard+staffSession": { queries: 4, rounds: 4 },
    });
  });

  it("customer", async () => {
    browser.cookie = await signIn(CUSTOMER, PASSWORD);
    const { queries, rounds } = await request(() => customerSession());
    expect({ queries, rounds }).toEqual({ queries: 3, rounds: 3 });
  });
});

// The checks the lookups carry must hold on the very next request, whatever order the lookups run in.
describe("staff refusals", () => {
  const EMAIL = "chain-staff@example.test";
  let publicId = "";
  let userId = 0n;
  let orgId = "";

  beforeAll(async () => {
    const row = await createUser(EMAIL, "member");
    publicId = row.publicId;
    userId = row.id;
    const [org] = await db.select({ id: organization.id }).from(organization).limit(1);
    orgId = org!.id;
    await db.insert(member).values({ organizationId: orgId, userId, role: "admin" });
    browser.cookie = await signIn(EMAIL, PASSWORD);
    await request(() => staffSession());
  });
  afterAll(async () => {
    pg.unsafe = unsafe as Unsafe;
    await db.delete(users).where(eq(users.publicId, publicId));
  });

  const restore = async () => {
    await db.update(users).set({ status: "active" }).where(eq(users.id, userId));
    await db.insert(member).values({ organizationId: orgId, userId, role: "admin" }).onConflictDoNothing();
  };

  it("admits an active member", async () => {
    expect(await redirectOf(() => staffSession())).toBeNull();
  });

  it("refuses a suspended user whose session is still alive", async () => {
    await db.update(users).set({ status: "suspended" }).where(eq(users.id, userId));
    expect(await redirectOf(() => staffSession())).toBe("/login?suspended=1");
    await restore();
  });

  it("sends a user with no member row to /no-access", async () => {
    await db.delete(member).where(eq(member.userId, userId));
    expect(await redirectOf(() => staffSession())).toBe("/no-access");
    await restore();
  });

  it("answers /no-access before the status when both fail", async () => {
    await db.update(users).set({ status: "suspended" }).where(eq(users.id, userId));
    await db.delete(member).where(eq(member.userId, userId));
    expect(await redirectOf(() => staffSession())).toBe("/no-access");
    await restore();
  });

  it("refuses a guarded call once the member row is gone", async () => {
    await db.delete(member).where(eq(member.userId, userId));
    await expect(request(() => guard({ order: ["read"] }))).rejects.toBeDefined();
    await restore();
  });
});
