import { ValidationError } from "@foundry/commons";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { merchantApi, type MerchantApi } from "./api";
import type { MerchantSlice } from "./connection";
import type { ListingDetails } from "./details";
import { buildProducts } from "./products";

export type SyncDeps = {
  merchant: Pick<MerchantSlice, "get" | "update">;
  /** Null while Google is not connected. */
  token: () => Promise<string | null>;
  load: () => Promise<{ catalog: CatalogSnapshot; trial: { maxDays: number | null; weekdays: readonly string[] }; currency: string; origin: string; details: Record<string, ListingDetails>; images: Record<string, string> }>;
  /** One run at a time. Resolves to the release function, or null while another run holds it. */
  lock: () => Promise<(() => Promise<void>) | null>;
  /** False off the live site: its links would point at this machine. */
  canPublish: () => boolean;
  /** Test seam for the time budget. */
  now?: () => number;
  api?: (token: string) => MerchantApi;
};

export type SyncResult = { pushed: number; removed: number; error: string | null };

const message = (e: unknown) => (e instanceof Error ? e.message : "Sync failed");

/** One run, including the daily one inside the page refresh, stops after this and carries on next time. */
const BUDGET_MS = 60_000;
/** A run that never cleared its marker (the Worker was cut off) stops counting as running after this. */
const STALE_RUN_MS = 5 * 60_000;
export const BUSY = "A sync is already running. Try again in a few minutes.";
export const NOT_LIVE = "Only the live site can send products to Google.";

export async function exclusive<T>(deps: Pick<SyncDeps, "lock">, run: () => Promise<T>): Promise<T> {
  const release = await deps.lock();
  if (!release) throw new ValidationError(BUSY);
  try {
    return await run();
  } finally {
    await release();
  }
}

export async function merchantClient(deps: Pick<SyncDeps, "token" | "api">) {
  const token = await deps.token();
  if (!token) throw new ValidationError("Connect Google first");
  return (deps.api ?? merchantApi)(token);
}

/** The data source to push into: the saved one while Google still has it, otherwise a new one (its products went with the old one). */
async function liveDataSource(api: MerchantApi, accountId: string, saved: string | null): Promise<{ dataSource: string; replaced: boolean }> {
  if (saved && (await api.dataSourceExists(saved))) return { dataSource: saved, replaced: false };
  return { dataSource: await api.createDataSource(accountId), replaced: true };
}
const LOG_LIMIT = 200;
export type Log = (text: string) => Promise<void>;
/** Each line is saved as it happens, so the page can show a sync that is still running. */
export function syncLogger(deps: Pick<SyncDeps, "merchant">): Log {
  const lines: { at: number; text: string }[] = [];
  return async (text) => {
    lines.push({ at: Date.now(), text });
    if (lines.length > LOG_LIMIT) lines.shift();
    await deps.merchant.update({ syncLog: lines }).catch(() => {});
  };
}
async function pushChanges(deps: SyncDeps, result: SyncResult, log: Log): Promise<void> {
    const cfg = await deps.merchant.get();
    const { accountId, dataSource } = cfg;
    if (!cfg.installed || !accountId || !dataSource) return;
    if (!deps.canPublish()) throw new ValidationError(NOT_LIVE);
    const api = await merchantClient(deps);
    // Loaded before any delete: a failed load must not read as "nothing is on sale".
    const loaded = await deps.load();
    if (loaded.currency !== "CAD") throw new ValidationError(`The Canadian listing needs prices in CAD, not ${loaded.currency}`);
    const { items } = buildProducts(loaded);
    await log("Checking the Google data source");
    const source = await liveDataSource(api, accountId, dataSource);
    if (source.replaced) await log("The data source was gone from Google, so a new one was made");
    const dataSourceName = source.dataSource;
    const before = source.replaced ? [] : cfg.pushed;
    if (source.replaced) await deps.merchant.update({ dataSource: dataSourceName, pushed: [] });
    const held = new Set(before);
    const now = deps.now ?? Date.now;
    const deadline = now() + BUDGET_MS;
    const outOfTime = () => {
      if (now() <= deadline) return false;
      result.error ??= "Stopped after 60 seconds. The rest goes at the next sync.";
      return true;
    };

    await log(`${items.length} ${items.length === 1 ? "meal size" : "meal sizes"} on sale`);
    for (const [i, item] of items.entries()) {
      if (outOfTime()) {
        await log(result.error!);
        break;
      }
      try {
        await api.insert(accountId, dataSourceName, item);
        held.add(item.offerId);
        result.pushed++;
        await log(`Sent ${item.title} (${i + 1}/${items.length})`);
      } catch (e) {
        result.error ??= message(e);
        await log(`Failed ${item.title} (${i + 1}/${items.length}): ${message(e)}`);
      }
    }
    const wanted = new Set(items.map((i) => i.offerId));
    const gone = before.filter((id) => !wanted.has(id));
    if (gone.length > 0) await log(`Removing ${gone.length} ${gone.length === 1 ? "product" : "products"} no longer on sale`);
    for (const offerId of gone) {
      if (outOfTime()) {
        await log(result.error!);
        break;
      }
      try {
        await api.remove(accountId, dataSourceName, offerId);
        held.delete(offerId);
        result.removed++;
        await log(`Removed ${offerId}`);
      } catch (e) {
        result.error ??= message(e);
        await log(`Could not remove ${offerId}: ${message(e)}`);
      }
    }
    const latest = await deps.merchant.get();
    // Uninstalled or moved to another account meanwhile: these ids do not belong to that configuration.
    if (!latest.installed || latest.accountId !== accountId || latest.dataSource !== dataSourceName) return;
    await deps.merchant.update({ pushed: [...held].sort(), lastSyncAt: Date.now(), lastError: result.error });
    await log(`Done: ${result.pushed} sent, ${result.removed} removed${result.error ? ", with errors" : ""}`);
}

/** Empties the activity log. Not while a sync is running: that would wipe the progress the page is showing. */
export async function clearSyncLog(deps: Pick<SyncDeps, "merchant">): Promise<void> {
  const { syncStartedAt } = await deps.merchant.get();
  if (syncStartedAt !== null && Date.now() - syncStartedAt < STALE_RUN_MS) throw new ValidationError("A sync is running. Clear the log when it finishes.");
  await deps.merchant.update({ syncLog: [], syncStartedAt: null });
}

/** Make Merchant Center match the meal sizes on sale. Never throws: the outcome is stored for the settings page. */
export async function syncMerchant(deps: SyncDeps): Promise<SyncResult> {
  const result: SyncResult = { pushed: 0, removed: 0, error: null };
  const log = syncLogger(deps);
  try {
    await exclusive(deps, async () => {
      // Inside the lock, so a run turned away as busy leaves the running one's log alone.
      await deps.merchant.update({ syncStartedAt: Date.now(), syncLog: [] });
      try {
        await pushChanges(deps, result, log);
      } finally {
        await deps.merchant.update({ syncStartedAt: null }).catch(() => {});
      }
    });
  } catch (e) {
    result.error = message(e);
    // A busy lock says nothing about the last sync.
    if (result.error !== BUSY) {
      await deps.merchant.update({ lastError: result.error }).catch(() => {});
      await log(`Stopped: ${result.error}`);
    }
  }
  return result;
}

export async function connectMerchant(deps: SyncDeps, input: { accountId: string; developerEmail: string }): Promise<void> {
  const accountId = input.accountId.trim();
  const developerEmail = input.developerEmail.trim();
  if (!/^\d{3,20}$/.test(accountId)) throw new ValidationError("The Merchant Center account ID is a number");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(developerEmail)) throw new ValidationError("Enter a developer email address");
  if (!deps.canPublish()) throw new ValidationError(NOT_LIVE);

  await exclusive(deps, async () => {
    const cfg = await deps.merchant.get();
    if (!cfg.installed) throw new ValidationError("Install Google Merchant Center first");
    const api = await merchantClient(deps);
    await api.registerGcp(accountId, developerEmail);
    const saved = cfg.accountId === accountId ? cfg.dataSource : null;
    const { dataSource, replaced } = await liveDataSource(api, accountId, saved);
    await deps.merchant.update({
      accountId,
      dataSource,
      // Another account's products cannot be deleted through this one, and a lost data source took its own with it.
      ...(saved && !replaced ? {} : { pushed: [], lastSyncAt: null, lastError: null }),
    });
  });
}

/** Returns how many products Google still holds. */
async function removeHeld(deps: SyncDeps): Promise<number> {
  const cfg = await deps.merchant.get();
  if (!cfg.accountId || !cfg.dataSource || cfg.pushed.length === 0) return 0;
  if (!deps.canPublish()) throw new ValidationError(NOT_LIVE);
  const api = await merchantClient(deps);
  const left: string[] = [];
  for (const offerId of cfg.pushed) {
    try {
      await api.remove(cfg.accountId, cfg.dataSource, offerId);
    } catch {
      left.push(offerId);
    }
  }
  await deps.merchant.update({ pushed: left });
  return left.length;
}

const leftover = (n: number) => `${n} ${n === 1 ? "product" : "products"} could not be removed from Google`;

export async function removeAllProducts(deps: SyncDeps): Promise<void> {
  await exclusive(deps, async () => {
    const left = await removeHeld(deps);
    if (left) throw new ValidationError(leftover(left));
  });
}

/** Removes the listings, then forgets the account. Images stay for a later reconnect. */
export async function disconnectMerchant(deps: SyncDeps): Promise<void> {
  await exclusive(deps, async () => {
    const left = await removeHeld(deps);
    if (left) throw new ValidationError(`${leftover(left)}. Try again.`);
    await deps.merchant.update({ accountId: null, dataSource: null, pushed: [], lastSyncAt: null, lastError: null });
  });
}
