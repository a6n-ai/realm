import { ValidationError } from "@foundry/commons";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { merchantApi, type MerchantApi } from "./api";
import type { MerchantSlice } from "./connection";
import { buildProducts } from "./products";

export type SyncDeps = {
  merchant: Pick<MerchantSlice, "get" | "update">;
  /** Null while Google is not connected. */
  token: () => Promise<string | null>;
  load: () => Promise<{ catalog: CatalogSnapshot; trial: { maxDays: number | null; weekdays: readonly string[] }; currency: string; origin: string }>;
  /** One run at a time. Resolves to the release function, or null while another run holds it. */
  lock: () => Promise<(() => Promise<void>) | null>;
  /** False off the live site: its links would point at this machine. */
  canPublish: () => boolean;
  /** Test seam for the time budget. */
  now?: () => number;
  api?: (token: string) => MerchantApi;
};

export type SyncResult = { pushed: number; removed: number; skipped: number; error: string | null };

const message = (e: unknown) => (e instanceof Error ? e.message : "Sync failed");

/** One run, including the daily one inside the page refresh, stops after this and carries on next time. */
const BUDGET_MS = 60_000;
export const BUSY = "A sync is already running. Try again in a few minutes.";
const NOT_LIVE = "Only the live site can send products to Google.";

async function exclusive<T>(deps: SyncDeps, run: () => Promise<T>): Promise<T> {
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

async function pushChanges(deps: SyncDeps, result: SyncResult): Promise<void> {
    const cfg = await deps.merchant.get();
    const { accountId, dataSource } = cfg;
    if (!cfg.installed || !accountId || !dataSource) return;
    if (!deps.canPublish()) throw new ValidationError(NOT_LIVE);
    const api = await merchantClient(deps);
    // Loaded before any delete: a failed load must not read as "nothing is on sale".
    const loaded = await deps.load();
    if (loaded.currency !== "CAD") throw new ValidationError(`The Canadian listing needs prices in CAD, not ${loaded.currency}`);
    const { items, skipped } = buildProducts({ ...loaded, images: cfg.images });
    result.skipped = skipped.length;
    const held = new Set(cfg.pushed);
    const now = deps.now ?? Date.now;
    const deadline = now() + BUDGET_MS;
    const outOfTime = () => {
      if (now() <= deadline) return false;
      result.error ??= "Stopped after 60 seconds. The rest goes at the next sync.";
      return true;
    };

    for (const item of items) {
      if (outOfTime()) break;
      try {
        await api.insert(accountId, dataSource, item);
        held.add(item.offerId);
        result.pushed++;
      } catch (e) {
        result.error ??= message(e);
      }
    }
    const wanted = new Set(items.map((i) => i.offerId));
    for (const offerId of cfg.pushed.filter((id) => !wanted.has(id))) {
      if (outOfTime()) break;
      try {
        await api.remove(accountId, dataSource, offerId);
        held.delete(offerId);
        result.removed++;
      } catch (e) {
        result.error ??= message(e);
      }
    }
    const latest = await deps.merchant.get();
    // Uninstalled or moved to another account meanwhile: these ids do not belong to that configuration.
    if (!latest.installed || latest.accountId !== accountId || latest.dataSource !== dataSource) return;
    await deps.merchant.update({ pushed: [...held].sort(), skipped, lastSyncAt: Date.now(), lastError: result.error });
}

/** Make Merchant Center match the trial sizes on sale. Never throws: the outcome is stored for the settings page. */
export async function syncMerchant(deps: SyncDeps): Promise<SyncResult> {
  const result: SyncResult = { pushed: 0, removed: 0, skipped: 0, error: null };
  try {
    await exclusive(deps, () => pushChanges(deps, result));
  } catch (e) {
    result.error = message(e);
    // A busy lock says nothing about the last sync.
    if (result.error !== BUSY) await deps.merchant.update({ lastError: result.error }).catch(() => {});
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
    const same = cfg.accountId === accountId && cfg.dataSource;
    await deps.merchant.update({
      accountId,
      dataSource: same ? cfg.dataSource : await api.createDataSource(accountId),
      // Another account's products cannot be deleted through this one.
      ...(same ? {} : { pushed: [], lastSyncAt: null, lastError: null }),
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
    await deps.merchant.update({ accountId: null, dataSource: null, pushed: [], skipped: [], lastSyncAt: null, lastError: null });
  });
}
