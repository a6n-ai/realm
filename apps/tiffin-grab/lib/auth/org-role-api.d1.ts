import { APIError } from "better-auth/api";
import { ValidationError } from "@foundry/commons";
import type { Permissions } from "@foundry/auth";
import { getAuthD1 } from "./index.d1";

export type OrgRoleRecord = { id: string; role: string; permission: Permissions; organizationId: string };

// createOrganizationPlugin's return type drops the dynamic-access-control endpoints; they are mounted at runtime.
type OrgRoleEndpoints = {
  createOrgRole(ctx: { headers: Headers; body: { role: string; permission: Permissions; organizationId?: string } }): Promise<{ roleData: OrgRoleRecord }>;
  updateOrgRole(ctx: {
    headers: Headers;
    body: { roleId: string; organizationId?: string; data: { roleName?: string; permission?: Permissions } };
  }): Promise<unknown>;
  deleteOrgRole(ctx: { headers: Headers; body: { roleId: string; organizationId?: string } }): Promise<unknown>;
};

// A getter: the D1 auth instance is built on first use inside a request, not at module load.
export const orgRoleApi = new Proxy({} as OrgRoleEndpoints, { get: (_t, key) => (getAuthD1().api as unknown as Record<string | symbol, unknown>)[key] });

/** Better Auth refusals (grant beyond your own rights, unknown role...) become action errors, not thrown server errors. */
export async function authApi<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof APIError) throw new ValidationError(e.message || "Request refused.");
    throw e;
  }
}
