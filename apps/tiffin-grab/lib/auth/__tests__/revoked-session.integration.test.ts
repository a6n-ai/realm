// @vitest-db
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({ cookie: "" }));
vi.mock("@/lib/web/headers", () => ({
  headers: async () => new Headers({ cookie: browser.cookie, host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
}));

const { db } = await import("@/db/client");
const { users } = await import("@/db/schema");
const { auth } = await import("@/lib/auth");
const { getSession } = await import("@/lib/auth/session");
const { usersService } = await import("@/lib/services/users.service");

const EMAIL = "revoked-session@example.test";
const PASSWORD = "Revoked-session-123!";
let publicId = "";

async function signedIn() {
  const context = await auth.$context;
  const create = context.internalAdapter.createUser as unknown as (data: Record<string, unknown>) => Promise<{ id: string }>;
  const { id } = await create.call(context.internalAdapter, { email: EMAIL, name: "Revoked Session", emailVerified: true, role: "user", status: "active", passwordSet: true });
  await context.internalAdapter.linkAccount({ userId: id, providerId: "credential", accountId: id, password: await context.password.hash(PASSWORD) });
  const [row] = await db.select({ publicId: users.publicId }).from(users).where(eq(users.email, EMAIL));
  publicId = row!.publicId;
  const res = await auth.api.signInEmail({ body: { email: EMAIL, password: PASSWORD }, headers: new Headers({ host: "localhost:3000" }), asResponse: true });
  browser.cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  // A cached copy of the session in a cookie is what could outlive a revocation.
  expect(browser.cookie).not.toContain("session_data=");
  expect((await getSession())?.user.id).toBe(publicId);
}

/** Done from another browser, as an admin would. */
async function elsewhere(change: () => Promise<unknown>) {
  const kept = browser.cookie;
  browser.cookie = "";
  await change();
  browser.cookie = kept;
}

afterEach(async () => {
  browser.cookie = "";
  await db.delete(users).where(eq(users.publicId, publicId));
});

describe("a revoked session stops on the next request", () => {
  it("after the account is suspended", async () => {
    await signedIn();
    await elsewhere(() => usersService.setStatus(publicId, "suspended"));
    expect(await getSession()).toBeNull();
  });

  it("after the account is deleted", async () => {
    await signedIn();
    await elsewhere(() => usersService.softDelete(publicId));
    expect(await getSession()).toBeNull();
  });

  it("after its sessions are revoked", async () => {
    await signedIn();
    await elsewhere(() => usersService.revokeSessions(publicId));
    expect(await getSession()).toBeNull();
  });

  // Better Auth's own routes read the session themselves, so the app's read is not enough.
  it("on Better Auth's own routes too", async () => {
    await signedIn();
    await elsewhere(() => usersService.setStatus(publicId, "suspended"));
    const headers = new Headers({ cookie: browser.cookie, host: "localhost:3000" });
    const update = await auth.api.updateUser({ body: { name: "Still Here" }, headers, asResponse: true });
    expect({ status: update.status, renewed: update.headers.getSetCookie().some((c) => /session_data=[^;]/.test(c)) }).toEqual({ status: 401, renewed: false });
    expect(await auth.api.getSession({ headers })).toBeNull();
  });
});
