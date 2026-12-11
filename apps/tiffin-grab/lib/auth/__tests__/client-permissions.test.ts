import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "@foundry/commons";
import type { Role } from "better-auth/plugins/access";
import { ac, orgRoles } from "../permissions";

const ctx = vi.hoisted(() => ({ active: "main", platformRole: null as string | null, role: null as unknown }));
vi.mock("@/lib/auth/session", () => ({
  getSession: async () => ({ user: { id: "u1", platformRole: ctx.platformRole }, session: { activeOrganizationId: ctx.active } }),
}));
vi.mock("@/lib/services/organizations.service", () => ({ getDefaultOrgId: async () => "main" }));
// The caller holds `ctx.role` in whichever organization is asked about.
vi.mock("@/lib/auth/org-access", () => {
  const accessIn = async (organizationId: string) =>
    ctx.platformRole === "super_admin"
      ? { kind: "platform", userId: "u1" }
      : { kind: "member", userId: "u1", organizationId, roles: [ctx.role as Role] };
  return { getOrgAccess: () => accessIn(ctx.active), getOrgAccessFor: accessIn, effectivePermissions: () => ({}), rolePermissions: async () => null };
});
vi.mock("@/lib/identity/audit", () => ({ recordAudit: vi.fn(), AUDIT_REPEAT_WINDOW_MS: 600_000 }));
vi.mock("@/lib/identity/user-ids", () => ({ userIdByPublicId: vi.fn(async () => 7n) }));

const { can, canIn, requirePermission, requirePermissionIn } = await import("../guards");

/** One data set for the whole app, so only the default client's staff may touch it. */
const APP_WIDE: Record<string, string[]>[] = [
  { settings: ["write"] },
  { catalog: ["write"] },
  { menu: ["publish"] },
  { finance: ["manage"] },
  { finance: ["refund"] },
  { wallet: ["give"] },
  { customer: ["read"] },
  { notification: ["send"] },
  { order: ["write"] },
  { order: ["cancel"] },
];
const PER_CLIENT: Record<string, string[]>[] = [{ order: ["read"] }, { delivery: ["manage"] }, { member: ["update"] }, { invitation: ["create"], staff: ["invite"] }];

beforeEach(() => {
  ctx.active = "main";
  ctx.platformRole = null;
  ctx.role = orgRoles.admin;
});

describe("an admin of a client other than the default one", () => {
  beforeEach(() => {
    ctx.active = "other";
  });

  it.each(APP_WIDE)("may not use %o", async (perms) => {
    expect(await can(perms)).toBe(false);
    await expect(requirePermission(perms)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each(PER_CLIENT)("may use %o", async (perms) => {
    expect(await can(perms)).toBe(true);
    await expect(requirePermission(perms)).resolves.toBeUndefined();
  });

  it("may not combine an allowed permission with an app-wide one", async () => {
    expect(await can({ delivery: ["manage"], settings: ["write"] })).toBe(false);
  });

  it("gets nothing app-wide from a custom role either", async () => {
    ctx.role = ac.newRole({ catalog: ["write"] });
    expect(await can({ catalog: ["write"] })).toBe(false);
  });
});

describe("who is not limited", () => {
  it.each(APP_WIDE)("the default client's admin may use %o", async (perms) => {
    await expect(requirePermission(perms)).resolves.toBeUndefined();
  });

  it("a super admin may, from any client", async () => {
    ctx.active = "other";
    ctx.platformRole = "super_admin";
    await expect(requirePermission({ settings: ["write"] })).resolves.toBeUndefined();
  });
});

describe("a check against a named organization", () => {
  it("is limited by that organization, not the active one", async () => {
    expect(await canIn("other", { settings: ["write"] })).toBe(false);
    await expect(requirePermissionIn("other", { settings: ["write"] })).rejects.toBeInstanceOf(ForbiddenError);
    ctx.active = "other";
    expect(await canIn("main", { settings: ["write"] })).toBe(true);
  });
});
