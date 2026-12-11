import { activeStaffWhere } from "@/lib/staff/staff-roster";
import { inDefaultClient } from "@/lib/staff/client-staff";
import { can } from "@/lib/auth/guards";
import { and, eq } from "drizzle-orm";
import { ForbiddenError, ValidationError } from "@foundry/commons";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { getSession } from "@/lib/auth/session";

export async function canReassign(): Promise<boolean> {
  if (!(await getSession())?.user) return false;
  return can({ member: ["update"] });
}

export async function assertReassignAllowed(): Promise<void> {
  if (!(await canReassign())) throw new ForbiddenError("Reassignment is not enabled for this account");
}

// Resolves a new-owner candidate by public_id, restricted to real staff
// accounts (admin/member, non-system) — a bare publicId lookup would let a
// caller set a customer or system account as owner.
export async function resolveAssignableOwner(
  ownerPublicId: string,
): Promise<{ id: bigint; name: string }> {
  const [owner] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(
      and(eq(users.publicId, ownerPublicId), activeStaffWhere(), await inDefaultClient()),
    )
    .limit(1);
  if (!owner) throw new ValidationError("Unknown or ineligible owner");
  return { id: owner.id, name: owner.name ?? "Staff" };
}
