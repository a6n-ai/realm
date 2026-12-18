"use server";

import type { FacetDef } from "@foundry/design-system";
import { db } from "@/db/d1/client";
import { getSession } from "@/lib/auth/session.d1";
import type { FilterPreset } from "@/lib/list/presets";
import { filterRecommendations, recordFilterUse, type FilterUsageActor } from "./filter-usage.service.d1";

// The actor is the signed-in user and their active client; the service drops anyone who is not staff.
async function actor(): Promise<FilterUsageActor | null> {
  const session = await getSession();
  return session?.user ? { userId: session.user.id, organizationId: session.session.activeOrganizationId ?? null } : null;
}

export async function recordFilterUseAction(path: string, query: string, fields: string[]): Promise<void> {
  await recordFilterUse(db, await actor(), path, query, fields);
}

export async function filterRecommendationsAction(path: string, spec: FacetDef[]): Promise<FilterPreset[]> {
  return filterRecommendations(db, await actor(), path, spec);
}
