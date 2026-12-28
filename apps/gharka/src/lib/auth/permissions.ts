import { createAccessControl as createAc } from "better-auth/plugins/access";
import { adminAc, defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";
// ---- Organisations (Better Auth organization plugin).

/** The app's own resources, on top of Better Auth's default statements. */
export const appStatement = { kitchen: ["read", "update", "labels"], customer: ["read", "create", "update"], order: ["read", "create", "update", "cancel"], inquiry: ["read", "create", "update"], payment: ["read", "create", "refund", "settings"], discount: ["read", "update"], wallet: ["read", "adjust"], settings: ["read", "update"], notification: ["read", "write", "send"], ticket: ["read", "create", "update"], analytics: ["read"] } as const;

export const orgStatement = { ...defaultStatements, ...appStatement } as const;
export const orgAc = createAc(orgStatement);

export const orgRoles = {
  owner: orgAc.newRole({ ...ownerAc.statements, ...appStatement }),
  admin: orgAc.newRole({ ...adminAc.statements, ...appStatement }),
  // Members see the kitchen, take customers and orders over the phone and pause days; changing
  // prices and recipes, editing an existing customer, cancelling an order, refunds, Stripe settings, discounts and wallet adjustments are for owners and admins.
  member: orgAc.newRole({ ...memberAc.statements, kitchen: ["read", "labels"], customer: ["read", "create"], order: ["read", "create", "update"], inquiry: ["read", "create", "update"], payment: ["read", "create"], discount: ["read"], wallet: ["read"], settings: ["read"], notification: ["read"], ticket: ["read", "create", "update"] }),
};

export type OrgRole = keyof typeof orgRoles;
export type OrgPermission = {
  [R in keyof typeof orgStatement]: `${R}:${(typeof orgStatement)[R][number]}`;
}[keyof typeof orgStatement];

/** Built-in role check, for pure code paths (tests, nav fallbacks). Custom roles go through the plugin's hasPermission. */
export function staticAllows(role: OrgRole, permission: OrgPermission): boolean {
  const [resource, action] = permission.split(":") as [string, string];
  return orgRoles[role]?.authorize({ [resource]: [action] } as never).success ?? false;
}

/** Every grantable permission, as "resource:action". */
export const ALL_PERMISSIONS = Object.entries(orgStatement).flatMap(([r, actions]) =>
  (actions as readonly string[]).map((a) => `${r}:${a}` as OrgPermission),
);
export const isPermission = (p: string): p is OrgPermission => (ALL_PERMISSIONS as string[]).includes(p);

export type Permission = OrgPermission;
export type Statements = Partial<Record<string, readonly string[]>>;

export const isBuiltInRole = (role: string): role is OrgRole => Object.hasOwn(orgRoles, role);

/** Flattens a role's statements to "resource:action" strings, dropping anything outside the catalogue. */
export function permissionsOf(statements: Statements): OrgPermission[] {
  return Object.entries(statements)
    .flatMap(([r, actions]) => (actions ?? []).map((a) => `${r}:${a}`))
    .filter(isPermission);
}

/** Built-in roles' permissions. A member row may hold several roles, comma-separated (Better Auth). */
export function builtInPermissions(role: OrgRole): OrgPermission[] {
  return permissionsOf(orgRoles[role].statements as Statements);
}

/** People who can see the Members page. */
export const canManageMembers = (p: readonly OrgPermission[]) =>
  p.includes("invitation:create") || p.includes("member:update") || p.includes("member:delete");

/** Labels for the permission grid on the Roles page, grouped by resource. */
export const PERMISSION_GROUPS: { resource: string; label: string; actions: { permission: OrgPermission; label: string }[] }[] = [
  { resource: "analytics", label: "Analytics", actions: [
    { permission: "analytics:read", label: "See analytics dashboards" },
  ] },
  { resource: "inquiry", label: "Inquiries", actions: [
    { permission: "inquiry:read", label: "See leads" },
    { permission: "inquiry:create", label: "Add leads" },
    { permission: "inquiry:update", label: "Work leads: notes, stages, convert" },
  ] },
  { resource: "payment", label: "Payments", actions: [
    { permission: "payment:read", label: "See payments" },
    { permission: "payment:create", label: "Record payments and send Stripe links" },
    { permission: "payment:refund", label: "Refund payments" },
    { permission: "payment:settings", label: "Connect and disconnect Stripe" },
  ] },
  { resource: "discount", label: "Discounts", actions: [
    { permission: "discount:read", label: "See discounts" },
    { permission: "discount:update", label: "Add and change discounts" },
  ] },
  { resource: "settings", label: "Delivery settings", actions: [
    { permission: "settings:read", label: "See delivery days, cutoff, holidays and support hours" },
    { permission: "settings:update", label: "Change delivery days, cutoff, holidays and support hours" },
  ] },
  { resource: "notification", label: "Notifications", actions: [
    { permission: "notification:read", label: "See emails sent to customers and campaigns" },
    { permission: "notification:write", label: "Write campaign drafts" },
    { permission: "notification:send", label: "Schedule, pause, resume and cancel campaigns" },
  ] },
  { resource: "ticket", label: "Support tickets", actions: [
    { permission: "ticket:read", label: "See support tickets" },
    { permission: "ticket:create", label: "Log tickets" },
    { permission: "ticket:update", label: "Reply, add notes and change status" },
  ] },
  { resource: "wallet", label: "Wallet", actions: [
    { permission: "wallet:read", label: "See wallet balances and history" },
    { permission: "wallet:adjust", label: "Credit and debit wallets" },
  ] },
  { resource: "order", label: "Orders", actions: [
    { permission: "order:read", label: "See orders and their deliveries" },
    { permission: "order:create", label: "Create orders" },
    { permission: "order:update", label: "Change delivery days and order details" },
    { permission: "order:cancel", label: "Cancel orders" },
  ] },
  { resource: "customer", label: "Customers", actions: [
    { permission: "customer:read", label: "See customers and their addresses" },
    { permission: "customer:create", label: "Add customers" },
    { permission: "customer:update", label: "Edit customers and addresses" },
  ] },
  { resource: "kitchen", label: "Kitchen", actions: [
    { permission: "kitchen:read", label: "See dishes, recipes and ingredients" },
    { permission: "kitchen:update", label: "Change dishes, recipes, ingredients, menus and meal sizes" },
    { permission: "kitchen:labels", label: "See customer names on the day list" },
  ] },
  { resource: "member", label: "Members", actions: [
    { permission: "invitation:create", label: "Invite people" },
    { permission: "invitation:cancel", label: "Cancel invites" },
    { permission: "member:create", label: "Add members" },
    { permission: "member:update", label: "Change roles" },
    { permission: "member:delete", label: "Remove members" },
  ] },
  { resource: "team", label: "Teams", actions: [
    { permission: "team:create", label: "Create teams" },
    { permission: "team:update", label: "Edit teams and their members" },
    { permission: "team:delete", label: "Delete teams" },
  ] },
  { resource: "ac", label: "Roles", actions: [
    { permission: "ac:read", label: "See roles" },
    { permission: "ac:create", label: "Create roles" },
    { permission: "ac:update", label: "Edit roles" },
    { permission: "ac:delete", label: "Delete roles" },
  ] },
  { resource: "organization", label: "Organisation", actions: [
    { permission: "organization:update", label: "Edit organisation details" },
    { permission: "organization:delete", label: "Delete the organisation" },
  ] },
];
