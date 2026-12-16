import { eq } from "drizzle-orm";
import type { Option } from "@foundry/design-system";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { listAssignableStaff } from "@/lib/staff/assignable-staff.d1";
import type { Visible } from "@/lib/tenant/org-scope.d1";

// Owner facet: readable ids in the URL, scoped to assignable staff (the only users who can own work).
export async function loadOwnerOptions(db: Db, visible: Visible, ownClient: string | null): Promise<Option[]> {
  const staff = await listAssignableStaff(db, visible, ownClient);
  return staff.map((row) => ({ value: row.publicId, label: row.name }));
}

/**
 * Orders-list filter options: plans, standard meal sizes, frequencies, and the zones and organizations the caller can see.
 * Not cached: D1 reads are local to the Worker's region and these five lists are small.
 */
export async function loadOrderFilterOptions(db: Db, visible: Visible) {
  const [planOptions, sizeOptions, zones, orgs, frequencyOptions] = await Promise.all([
    db.select({ value: s.plans.key, label: s.plans.name }).from(s.plans).orderBy(s.plans.name),
    db.select({ value: s.mealSizes.key, label: s.mealSizes.name }).from(s.mealSizes).where(eq(s.mealSizes.custom, false)).orderBy(s.mealSizes.name),
    db.select({ value: s.deliveryZones.name, label: s.deliveryZones.name, organizationId: s.deliveryZones.organizationId }).from(s.deliveryZones).where(eq(s.deliveryZones.active, true)).orderBy(s.deliveryZones.name),
    db.select({ value: s.organization.id, label: s.organization.name }).from(s.organization).orderBy(s.organization.name),
    db.select({ value: s.deliveryFrequencies.key, label: s.deliveryFrequencies.name }).from(s.deliveryFrequencies).orderBy(s.deliveryFrequencies.name),
  ]);
  const zoneOptions = [...new Map(
    zones
      .filter((z) => visible === "all" || (visible.length > 0 && z.organizationId != null && visible.includes(z.organizationId)))
      .map((z) => [z.value, z] as const),
  ).values()].map(({ value, label }) => ({ value, label }));
  const orgOptions = visible === "all" ? orgs : visible.length > 1 ? orgs.filter((o) => visible.includes(o.value)) : [];
  return { planOptions, sizeOptions, zoneOptions, orgOptions, frequencyOptions };
}
