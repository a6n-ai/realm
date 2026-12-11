// @vitest-db
// Counts the real Postgres round trips of each guard, as one GET server-function request makes them (request memo on).
// A fewer-queries change must lower a number here; a security check must never be what makes it lower.
import { and, eq, sql as dsql } from "drizzle-orm";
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
const { auditLog, member, organization, users } = await import("@/db/schema");
const { memberRoleOf, getOrgAccessFor } = await import("../org-access");
const { usersService } = await import("@/lib/services/users.service");
const { getDefaultOrgId } = await import("@/lib/services/organizations.service");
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

/** One request's context, handing back what fn returns (request() only reports counts). */
async function inRequest<T>(fn: () => Promise<T>): Promise<T> {
  holder.ctx = {};
  holder.request = new Request("http://localhost:3000/_serverFn/probe", { method: "GET", headers: { cookie: browser.cookie } });
  return fn();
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
    const staff = await createUser(STAFF, "member");
    publicIds.push(staff.publicId, (await createUser(CUSTOMER, "user")).publicId);
    await db.insert(member).values({ organizationId: (await getDefaultOrgId())!, userId: staff.id, role: "admin" });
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
    const { loadDashboardContext: layout, guard: guarded, "guard+staffSession": both, ...auth } = out;
    expect(layout!.rounds).toBeLessThanOrEqual(6);
    expect(layout!.queries).toBeLessThanOrEqual(18);
    // guard() also asks which client is the default, beside the other lookups: one more query, and no more rounds.
    // Which answers first varies, so its rounds are a ceiling.
    expect([guarded!.queries, both!.queries]).toEqual([4, 5]);
    expect(guarded!.rounds).toBeLessThanOrEqual(3);
    expect(both!.rounds).toBeLessThanOrEqual(4);
    expect(auth).toEqual({
      staffSession: { queries: 4, rounds: 3 },
      checkStaffGate: { queries: 4, rounds: 3 },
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
    orgId = (await getDefaultOrgId())!;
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
    try {
      await db.update(users).set({ status: "suspended" }).where(eq(users.id, userId));
      expect(await redirectOf(() => staffSession())).toBe("/login?suspended=1");
    } finally {
      await restore();
    }
  });

  it("sends a user with no member row to /no-access", async () => {
    try {
      await db.delete(member).where(eq(member.userId, userId));
      expect(await redirectOf(() => staffSession())).toBe("/no-access");
    } finally {
      await restore();
    }
  });

  it("answers /no-access before the status when both fail", async () => {
    try {
      await db.update(users).set({ status: "suspended" }).where(eq(users.id, userId));
      await db.delete(member).where(eq(member.userId, userId));
      expect(await redirectOf(() => staffSession())).toBe("/no-access");
    } finally {
      await restore();
    }
  });

  it("refuses a guarded call once the member row is gone", async () => {
    try {
      await db.delete(member).where(eq(member.userId, userId));
      // guard() turns the permission denial into forbidden(): the NEXT_FORBIDDEN error, not a DB or other failure.
      await expect(request(() => guard({ order: ["read"] }))).rejects.toThrow("NEXT_FORBIDDEN");
    } finally {
      await restore();
    }
  });
});

describe("customer refusals", () => {
  const EMAIL = "chain-customer-refusal@example.test";
  let publicId = "";
  let userId = 0n;

  beforeAll(async () => {
    const row = await createUser(EMAIL, "user");
    publicId = row.publicId;
    userId = row.id;
    browser.cookie = await signIn(EMAIL, PASSWORD);
  });
  afterAll(async () => {
    pg.unsafe = unsafe as Unsafe;
    await db.delete(users).where(eq(users.publicId, publicId));
  });

  it("admits an active customer, refuses a suspended one with a live session on the next call", async () => {
    expect(await redirectOf(() => customerSession())).toBeNull();
    try {
      await db.update(users).set({ status: "suspended" }).where(eq(users.id, userId));
      expect(await redirectOf(() => customerSession())).toBe("/login?suspended=1");
    } finally {
      await db.update(users).set({ status: "active" }).where(eq(users.id, userId));
    }
  });
});

describe("org scope of memberRoleOf", () => {
  const A_EMAIL = "chain-org-a@example.test";
  const B_EMAIL = "chain-org-b@example.test";
  let orgA = "";
  let orgB = "";
  let adminA: { id: bigint; publicId: string };
  let ownerInB: { id: bigint; publicId: string };

  beforeAll(async () => {
    const [base] = await db.select().from(organization).limit(1);
    orgA = base!.id;
    const [b] = await db.insert(organization).values({ name: "Chain scope B", slug: "chain-scope-b", clientCode: "CHAINB" }).returning({ id: organization.id });
    orgB = b!.id;
    adminA = await createUser(A_EMAIL, "member");
    ownerInB = await createUser(B_EMAIL, "member");
    await db.insert(member).values([
      { organizationId: orgA, userId: adminA.id, role: "admin" },
      { organizationId: orgA, userId: ownerInB.id, role: "admin" },
      { organizationId: orgB, userId: ownerInB.id, role: "owner" },
    ]);
  });
  afterAll(async () => {
    pg.unsafe = unsafe as Unsafe;
    for (const u of [adminA, ownerInB]) if (u) await db.delete(users).where(eq(users.publicId, u.publicId));
    if (orgB) await db.delete(organization).where(eq(organization.id, orgB));
  });

  it("reads the role of the org asked about, and none where the user has no row", async () => {
    expect(await inRequest(() => memberRoleOf(orgA, adminA.publicId))).toBe("admin");
    expect(await inRequest(() => memberRoleOf(orgB, adminA.publicId))).toBeNull();
  });

  it("reads a different role per org", async () => {
    expect(await inRequest(() => memberRoleOf(orgA, ownerInB.publicId))).toBe("admin");
    expect(await inRequest(() => memberRoleOf(orgB, ownerInB.publicId))).toBe("owner");
  });

  it("reads no row for a user that does not exist", async () => {
    expect(await inRequest(() => memberRoleOf(orgA, "usr_does_not_exist"))).toBeNull();
  });

  it("gives access in the org with a row and none in the other", async () => {
    browser.cookie = await signIn(A_EMAIL, PASSWORD);
    expect((await inRequest(() => getOrgAccessFor(orgA))).kind).toBe("member");
    expect(await inRequest(() => getOrgAccessFor(orgB))).toEqual({ kind: "none" });
  });
});

describe("SessionUpdatableService.read audit", () => {
  const ME = "chain-audit-me@example.test";
  const OTHER = "chain-audit-other@example.test";
  let me: { id: bigint; publicId: string };
  let other: { id: bigint; publicId: string };

  const readRows = async (entityPublicId: string) => {
    const [row] = await db
      .select({ n: dsql<number>`count(*)::int` })
      .from(auditLog)
      .where(and(eq(auditLog.entity, "users"), eq(auditLog.entityPublicId, entityPublicId), eq(auditLog.operation, "read")));
    return row!.n;
  };

  beforeAll(async () => {
    me = await createUser(ME, "member");
    other = await createUser(OTHER, "user");
    browser.cookie = await signIn(ME, PASSWORD);
  });
  afterAll(async () => {
    pg.unsafe = unsafe as Unsafe;
    for (const u of [me, other]) {
      if (!u) continue;
      await db.delete(auditLog).where(eq(auditLog.entityPublicId, u.publicId));
      await db.delete(users).where(eq(users.publicId, u.publicId));
    }
  });

  it("writes no audit row when the caller reads their own row", async () => {
    await inRequest(() => usersService.read(me.publicId));
    expect(await readRows(me.publicId)).toBe(0);
  });

  it("still audits a read of another user's row", async () => {
    await inRequest(() => usersService.read(other.publicId));
    expect(await readRows(other.publicId)).toBe(1);
    expect(await readRows(me.publicId)).toBe(0);
  });
});
