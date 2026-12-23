import { db } from "@/db/d1/client";
import { getMembersForOrgsD1 } from "@/lib/services/organization.page-data.d1";
import type { RoleValue } from "@foundry/commons";

export type MemberRow = {
  id: string; // users.publicId
  name: string | null;
  email: string | null;
  phone: string | null;
  role: RoleValue;
  memberId: string; // member.id, what setMemberRoles takes
  orgRole: string; // member.role: the role in that org (users.role is only the staff marker)
  status: "active" | "inactive" | "suspended" | "deleted";
  passwordSet: boolean;
  invitationStatus: "none" | "pending" | "expired" | "accepted";
  organizationId: string;
  joinedAt: Date;
};

/** Every row has a member row in one of `orgIds`. Empty `orgIds` returns [], never an unscoped query. */
export async function getMembersForOrgs(orgIds: string[]): Promise<MemberRow[]> {
  if (orgIds.length === 0) return [];
  return getMembersForOrgsD1(db, "all", orgIds, Date.now());
}
