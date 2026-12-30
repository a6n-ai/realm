import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePermission = vi.fn(async (_perms: Record<string, string[]>) => {});
const requireAdmin = vi.fn(async () => {});
const getSession = vi.fn();
const limit = vi.fn();
vi.mock("@/lib/auth/guards", () => ({ requirePermission, requireAdmin }));
vi.mock("@/lib/auth/session", () => ({ getSession }));
vi.mock("@/db/d1/client", () => ({ db: { select: () => ({ from: () => ({ where: () => ({ limit }) }) }) } }));

const { guard, guardAdmin, publicAccess, staffSession, customerSession } = await import("../lib/guarded");

const session = (role: string) => ({ user: { id: "u1", role, email: "a@b.c", name: "A", platformRole: null }, session: { activeOrganizationId: null } });
const row = (over: Record<string, unknown> = {}) => [{ id: 7n, name: "A", status: "active", passwordSet: true, ...over }];
const redirectsTo = async (run: () => Promise<unknown>, href: string) => {
  const thrown = await run().then(() => null, (e: unknown) => e);
  expect(thrown, `expected a redirect to ${href}`).toMatchObject({ options: { href } });
};

beforeEach(() => {
  requirePermission.mockReset().mockResolvedValue(undefined);
  getSession.mockReset().mockResolvedValue(session("admin"));
  limit.mockReset().mockResolvedValue(row());
});

describe("guard", () => {
  it("asks for exactly the permission it is given", async () => {
    await guard({ order: ["read"] });
    expect(requirePermission).toHaveBeenCalledWith({ order: ["read"] });
  });
  it("lets a refusal through, so the code after it never runs", async () => {
    requirePermission.mockRejectedValueOnce(new Error("forbidden"));
    const after = vi.fn();
    await expect((async () => { await guard({ order: ["read"] }); after(); })()).rejects.toThrow("forbidden");
    expect(after).not.toHaveBeenCalled();
  });
});

describe("guardAdmin", () => {
  it("asks for the admin role, and a refusal stops the caller", async () => {
    await guardAdmin();
    expect(requireAdmin).toHaveBeenCalledTimes(1);
    requireAdmin.mockRejectedValueOnce(new Error("forbidden"));
    await expect(guardAdmin()).rejects.toThrow("forbidden");
  });
});

describe("publicAccess", () => {
  it("needs a reason, because a server function is a public endpoint", () => {
    expect(() => publicAccess("  ")).toThrow(/reason/);
    expect(() => publicAccess("display settings")).not.toThrow();
  });
  it("checks no permission", () => {
    publicAccess("display settings");
    expect(requirePermission).not.toHaveBeenCalled();
  });
});

describe("staffSession repeats the dashboard layout checks", () => {
  it("no session goes to /login", async () => {
    getSession.mockResolvedValue(null);
    await redirectsTo(staffSession, "/login");
  });
  it("a customer goes to /me", async () => {
    getSession.mockResolvedValue(session("user"));
    await redirectsTo(staffSession, "/me");
  });
  it("an unknown role goes to /no-access", async () => {
    getSession.mockResolvedValue(session("guest"));
    await redirectsTo(staffSession, "/no-access");
  });
  it("a missing row goes to /login", async () => {
    limit.mockResolvedValue([]);
    await redirectsTo(staffSession, "/login");
  });
  it("a suspended account goes to /login?suspended=1", async () => {
    limit.mockResolvedValue(row({ status: "suspended" }));
    await redirectsTo(staffSession, "/login?suspended=1");
  });
  it("an account without a password goes to /set-password", async () => {
    limit.mockResolvedValue(row({ passwordSet: false }));
    await redirectsTo(staffSession, "/set-password");
  });
  it("admin and member pass and get the session back", async () => {
    for (const role of ["admin", "member"]) {
      getSession.mockResolvedValue(session(role));
      expect((await staffSession()).session.user.role).toBe(role);
    }
  });
});

describe("customerSession repeats the customer layout checks", () => {
  it("no session goes to /login and returns to /me", async () => {
    getSession.mockResolvedValue(null);
    await redirectsTo(customerSession, "/login?callbackUrl=/me");
  });
  it("staff go to /dashboard", async () => {
    await redirectsTo(customerSession, "/dashboard");
  });
  it("an unknown role goes to /no-access", async () => {
    getSession.mockResolvedValue(session("guest"));
    await redirectsTo(customerSession, "/no-access");
  });
  it("a missing row goes to /login", async () => {
    getSession.mockResolvedValue(session("user"));
    limit.mockResolvedValue([]);
    await redirectsTo(customerSession, "/login");
  });
  it("a suspended account goes to /login?suspended=1", async () => {
    getSession.mockResolvedValue(session("user"));
    limit.mockResolvedValue(row({ status: "suspended" }));
    await redirectsTo(customerSession, "/login?suspended=1");
  });
  it("does not send an account without a password to /set-password, which the layout never did", async () => {
    getSession.mockResolvedValue(session("user"));
    limit.mockResolvedValue(row({ passwordSet: false }));
    expect((await customerSession()).session.user.role).toBe("user");
  });
});
