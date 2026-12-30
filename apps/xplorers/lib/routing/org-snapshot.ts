import { db } from "@/db/d1/client";
import { organization } from "@/db/d1/schema";
import type { OrgSnapshot } from "./front-door";

// The organization table is a handful of rows, but every public request (and every
// router prefetch) did up to 3 sequential lookups before routing.
// ponytail: 60s snapshot per isolate; a new/renamed org shows up within a minute. Only the
// plain-data snapshot is shared: an in-flight query promise must not be, because Workers
// reject I/O started by another request.
let snapshot: OrgSnapshot | null = null;
// Tests rewrite org rows between requests, so they always read fresh.
const TTL_MS = process.env.NODE_ENV === "test" ? 0 : 60_000;

export async function loadOrgSnapshot(): Promise<OrgSnapshot> {
  if (snapshot && Date.now() - snapshot.at < TTL_MS) return snapshot;
  const rows = await db
    .select({ id: organization.id, clientCode: organization.clientCode, isDefault: organization.isDefaultLocation })
    .from(organization);
  const byCode = new Map<string, string>();
  for (const r of rows) if (r.clientCode) byCode.set(r.clientCode, r.id);
  snapshot = { byCode, defaultId: rows.find((r) => r.isDefault)?.id ?? null, at: Date.now() };
  return snapshot;
}
