import type { ResourceLabel } from "@foundry/crm";
import type { FacetDef } from "@foundry/design-system";
import type { RoleChoice } from "@/lib/auth/role-options.d1";
import type { UserStatusValue } from "./actions";

const USER_STATUSES: UserStatusValue[] = ["active", "inactive", "suspended", "deleted"];

// One spec for the server's parseFilterState and the browser's filters, so they stay in lockstep.
export const buildPeopleSpec = (roles: RoleChoice[], areas: ResourceLabel[]): FacetDef[] => [
  { kind: "multi", field: "role", label: "Role", options: roles.map((r) => ({ value: r.value, label: r.label })) },
  { kind: "multi", field: "area", label: "Area", options: areas.map((a) => ({ value: a.resource, label: a.label })) },
  { kind: "pills", field: "status", label: "Status", options: USER_STATUSES.map((s) => ({ value: s, label: s })) },
  { kind: "pills", field: "password", label: "Password", options: [{ value: "unset", label: "No password yet" }] },
  { kind: "search", fields: ["name", "email", "phone"] },
];
