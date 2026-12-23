import { ForbiddenError, ValidationError } from "@foundry/commons";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { assignableStaffWhere } from "@/lib/staff/assignable-staff.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export function canReassign(canUpdateMember: boolean): boolean {
  return canUpdateMember;
}

export function assertReassignAllowed(canUpdateMember: boolean): void {
  if (!canReassign(canUpdateMember)) {
    throw new ForbiddenError("Reassignment is not enabled for this account");
  }
}

/**
 * Resolves a new-owner candidate by id, restricted to active non-system staff
 * of the record's client (`ownClient`, null for the default client), who must be in `visible` — a bare lookup would let a caller assign a customer,
 * system account, or another client's staff as owner.
 */
export async function resolveAssignableOwner(
  db: Db,
  ownerPublicId: string,
  visible: Visible,
  ownClient: string | null,
): Promise<{ id: string; name: string }> {
  if (noVisibleOrgs(visible)) throw new ValidationError("Unknown or ineligible owner");
  const [owner] = await db
    .select({ id: s.users.id, name: s.users.name })
    .from(s.users)
    .where(and(eq(s.users.id, ownerPublicId), await assignableStaffWhere(db, visible, ownClient)))
    .limit(1);
  if (!owner) throw new ValidationError("Unknown or ineligible owner");
  return { id: owner.id, name: owner.name ?? "Staff" };
}
