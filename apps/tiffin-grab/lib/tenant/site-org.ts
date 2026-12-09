import { notFound } from "@/lib/web/navigation";
import { db } from "@/db/client";
import { organization } from "@/db/schema";
import { isTest } from "@/lib/runtime/env";

// The [org] segment of app/site/[org]/** is an organization id, or "brand" when the front door resolved none. Validated
// against the table so nothing can mint
// arbitrary cache keys. ponytail: 60s plain-data snapshot; a new org 404s for up to a minute.
const TTL_MS = isTest() ? 0 : 60_000;
let snapshot: { ids: Set<string>; at: number } | null = null;

async function orgIds(fresh = false): Promise<Set<string>> {
  if (!fresh && snapshot && Date.now() - snapshot.at < TTL_MS) return snapshot.ids;
  const rows = await db.select({ id: organization.id }).from(organization);
  snapshot = { ids: new Set(rows.map((r) => r.id)), at: Date.now() };
  return snapshot.ids;
}

export async function siteOrgId(param: string): Promise<string | null> {
  if (param === "brand") return null;
  // Unknown id: re-read once so a just-created franchise is not served (and cached) as a 404.
  if ((await orgIds()).has(param) || (await orgIds(true)).has(param)) return param;
  notFound();
}
