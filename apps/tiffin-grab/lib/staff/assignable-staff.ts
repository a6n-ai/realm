import { activeStaffWhere } from "@/lib/staff/staff-roster";
import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { member, users } from "@/db/schema";
import { requireStaffOrg } from "@/lib/auth/org-access";
import { staffCache } from "@/lib/staff/staff-cache";
import { inDefaultClient } from "@/lib/staff/client-staff";

// Owner pickers read the roster on every inquiry and order page, so it is cached.

async function roster(where: SQL | undefined) {
  const rows = await db.select({ publicId: users.publicId, name: users.name }).from(users).where(where).orderBy(asc(users.name));
  return rows.map((r) => ({ publicId: r.publicId, name: r.name ?? "Staff" }));
}

/** The default client's own staff for it; another client's staff see only their own team. */
export async function listAssignableStaff(): Promise<{ publicId: string; name: string }[]> {
  const ownClient = await requireStaffOrg();
  if (ownClient == null) return staffCache.getOrSet("all", async () => roster(and(activeStaffWhere(), await inDefaultClient())));
  // Not cached: member writes do not evict this cache.
  const team = db.select({ id: member.userId }).from(member).where(eq(member.organizationId, ownClient));
  return roster(and(activeStaffWhere(), inArray(users.id, team)));
}
