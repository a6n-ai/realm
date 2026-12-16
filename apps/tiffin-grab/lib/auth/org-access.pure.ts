import type { OrgAccess, Permissions } from "@foundry/auth";
import { appStatement, orgRoles } from "./permissions";

export type MemberAccess = {
  roles: string[];
  /** Aligned with `roles`: what each resolved role grants. */
  statements: Permissions[];
  /** Union across the roles, the same as effectivePermissions. */
  permissions: Permissions;
  /** resource -> action -> the roles that grant it. */
  grants: Record<string, Record<string, string[]>>;
  /** Names in the comma list that resolve to no built-in or custom role (deleted custom roles). */
  unresolved: string[];
};

export function resolveMemberAccess(memberRole: string, customRoles: Record<string, Permissions>): MemberAccess {
  const roles: string[] = [];
  const statements: Permissions[] = [];
  const unresolved: string[] = [];
  const permissions: Record<string, Set<string>> = {};
  const grants: Record<string, Record<string, string[]>> = {};
  for (const raw of memberRole.split(",")) {
    const name = raw.trim();
    if (!name) continue;
    // Object.hasOwn: a role named "constructor" must not resolve via the prototype.
    const granted = Object.hasOwn(orgRoles, name)
      ? (orgRoles as Record<string, { statements: Permissions }>)[name].statements
      : Object.hasOwn(customRoles, name)
        ? customRoles[name]
        : undefined;
    if (!granted) {
      unresolved.push(name);
      continue;
    }
    roles.push(name);
    statements.push(granted);
    for (const [resource, actions] of Object.entries(granted)) {
      const set = (permissions[resource] ??= new Set());
      const byAction = (grants[resource] ??= {});
      for (const action of actions) {
        set.add(action);
        (byAction[action] ??= []).push(name);
      }
    }
  }
  return {
    roles,
    statements,
    permissions: Object.fromEntries(Object.entries(permissions).map(([k, v]) => [k, [...v]])),
    grants,
    unresolved,
  };
}

/** What the viewer may hand out: their roles combined (platform admins: every app permission). */
export function effectivePermissions(access: OrgAccess): Permissions {
  if (access.kind === "none") return {};
  if (access.kind === "platform") return Object.fromEntries(Object.entries(appStatement).map(([k, v]) => [k, [...v]]));
  const out: Record<string, Set<string>> = {};
  for (const role of access.roles) {
    for (const [resource, actions] of Object.entries(role.statements)) {
      const set = (out[resource] ??= new Set());
      for (const a of actions as string[]) set.add(a);
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]));
}
