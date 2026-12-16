// D1 sibling of removeStopsBestEffort (stops.ts). The PG client reads the install flag from Postgres, so the one call this needs, delete_order,
// is made here against D1 instead of through it. Same behaviour: the route stamp stays when a removal fails, and nothing throws.
import { createLogger } from "@foundry/commons/logger";
import { inArray } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { isInstalled } from "@/lib/payments/integrations-config.d1";

const log = createLogger("optimoroute-stops-d1");
const BASE = "https://api.optimoroute.com/v1";
const TIMEOUT_MS = 20_000;
const RETRIES = 2;

export type OptimoSyncedRow = { publicId: string; routeSyncedAt: number | null };

export type StopsEnv = { apiKey?: string | null; fetch?: typeof fetch };

async function deleteOrder(orderNo: string, key: string, doFetch: typeof fetch): Promise<void> {
  // The key travels in the query string (the API offers no header auth), so it never reaches a log or an error.
  const url = `${BASE}/delete_order?key=${encodeURIComponent(key)}`;
  let last = "request failed";
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    let res: Response;
    try {
      res = await doFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderNo }), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      last = e instanceof Error ? e.message : "network error";
      continue;
    }
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { success?: boolean; message?: string } | null;
      if (data?.success === true) return;
      throw new Error(data?.message || "OptimoRoute returned success=false");
    }
    last = `OptimoRoute answered ${res.status}`;
    if (!(res.status === 429 || res.status >= 500)) break;
  }
  throw new Error(last);
}

/** The route stamp is the evidence a stop exists, so it stays when removal fails. `failed` lists the stops still on the route. */
export async function removeStopsBestEffort(db: Db, rows: OptimoSyncedRow[], env: StopsEnv = {}): Promise<{ removed: string[]; failed: string[] }> {
  const removed: string[] = [];
  const failed: string[] = [];
  const synced = rows.filter((r) => r.routeSyncedAt != null);
  if (!synced.length || !(await isInstalled(db, "optimoroute"))) return { removed, failed };
  const key = (env.apiKey ?? process.env.OPTIMOROUTE_API_KEY)?.trim();
  if (!key) {
    log.error("OPTIMOROUTE_API_KEY is not set; route stops were not removed");
    return { removed, failed: synced.map((r) => r.publicId) };
  }
  for (const row of synced) {
    try {
      await deleteOrder(row.publicId, key, env.fetch ?? fetch);
      removed.push(row.publicId);
    } catch (e) {
      failed.push(row.publicId);
      log.error({ err: e, publicId: row.publicId }, "optimoroute delete failed");
    }
  }
  if (removed.length) {
    try {
      await db.update(s.deliveries).set({ routeSyncedAt: null, routeDriverSerial: null, routeDriverName: null, routeStopNumber: null }).where(inArray(s.deliveries.id, removed));
    } catch (e) {
      log.error({ err: e, removed }, "optimoroute stop clear failed");
    }
  }
  return { removed, failed };
}
