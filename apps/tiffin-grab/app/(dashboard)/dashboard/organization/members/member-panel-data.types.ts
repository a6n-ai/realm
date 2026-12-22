import { getMembersForOrgs, type MemberRow } from "./members-query";
import type { AccessRow, ChipContext, PermissionMap } from "@foundry/crm";
import type { RoleChoice, RoleOption } from "@/lib/auth/role-options.d1";


export type MemberPanelData = {
  member: MemberRow;
  activeOrgId: string;
  /** The person's roles and the permissions they resolve to, from the same resolver the guards use. */
  access: AccessRow;
  chips: ChipContext;
  options: RoleChoice[];
  /** The viewer's own effective permissions: what "Create a role from these permissions" may grant. */
  grantable: PermissionMap;
  canCreateRole: boolean;
  /** The active org's role, plus other orgs by name only where the viewer may manage members. */
  memberships: { organizationId: string; name: string; role: string | null }[];
  /** Orgs the viewer may add this person to and the person is not in yet, with the roles the viewer may give there. */
  addableOrgs: { id: string; name: string; roles: RoleOption[] }[];
};
