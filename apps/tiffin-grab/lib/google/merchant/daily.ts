import { acquireLease } from "@/lib/runtime/lease.d1";
import { googleMerchant, runMerchantSync } from "./config";

// The site refresh wakes at midnight and at every promotion edge; one sync a day is enough to beat Google's 30 day expiry.
const WINDOW_MS = 20 * 60 * 60 * 1000;

/** The automatic sync. Returns a line for the cron log and never throws: it must not fail the page refresh. */
export async function runMerchantDaily(): Promise<string> {
  try {
    const cfg = await googleMerchant.get();
    if (!cfg.installed || !cfg.accountId) return "off";
    if (!(await acquireLease("google-merchant:sync", "daily", WINDOW_MS))) return "not due";
    const r = await runMerchantSync();
    return r.error ? `error: ${r.error}` : `${r.pushed} pushed, ${r.removed} removed`;
  } catch {
    return "failed";
  }
}
