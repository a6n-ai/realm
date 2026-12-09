import { parseIntegrationsConfig, type IntegrationsConfig, type IntegrationsConfigStore } from "@foundry/clover";
import { sql } from "drizzle-orm";
import { settingsCache, saveSetting } from "@/lib/settings";
import { db } from "@/db/client";
import { app } from "@/db/schema";

/** Non-payment plugins (Clover, …) — same JSONB singleton pattern as payment_config. */
export async function getIntegrationsConfig(): Promise<IntegrationsConfig> {
  return settingsCache.getOrSet("integrationsConfig", async () => {
    const [row] = await db.select({ cfg: app.integrationsConfig }).from(app).limit(1);
    return parseIntegrationsConfig(row?.cfg ?? undefined);
  });
}

export async function installedPlugins(): Promise<string[]> {
  const integrations = await getIntegrationsConfig();
  return Object.entries(integrations)
    .filter(([, v]) => (v as { installed?: boolean } | null)?.installed)
    .map(([k]) => k);
}

/** Cached read (settingsCache, 5 s per isolate on Workers): safe on hot paths, no extra query per call. */
export async function isInstalled(key: string): Promise<boolean> {
  const entry = (await getIntegrationsConfig())[key] as { installed?: boolean } | null | undefined;
  return entry?.installed === true;
}

/** An integration that is off gets no call: run `fn` only when `key` is installed, else return `off`. */
export async function whenInstalled<T>(key: string, fn: () => Promise<T>, off: T): Promise<T> {
  return (await isInstalled(key)) ? fn() : off;
}

// Uncached: Stripe writers are read-modify-write; a stale blob would resurrect wiped keys.
export async function getIntegrationsConfigFresh(): Promise<IntegrationsConfig> {
  const [row] = await db.select({ cfg: app.integrationsConfig }).from(app).limit(1);
  return parseIntegrationsConfig(row?.cfg ?? undefined);
}

export async function setIntegrationsConfig(cfg: IntegrationsConfig): Promise<void> {
  const parsed = parseIntegrationsConfig(cfg);
  await saveSetting({ integrationsConfig: parsed });
}

// Atomic single-key write: the webhook must not read-modify-write the whole blob
// (would race admin saves and could resurrect keys wiped by Disconnect).
export async function touchStripeLastEventAt(at: number): Promise<void> {
  await db.update(app).set({
    integrationsConfig: sql`jsonb_set(${app.integrationsConfig}, '{stripe,lastEventAt}', to_jsonb(${at}::bigint), true)`,
  }).where(sql`${app.integrationsConfig} ? 'stripe'`);
  await settingsCache.evictAll();
}

// Plugin WRITERS (clover, google-reviews, install/uninstall...) read-modify-write the whole
// blob, so their read must be uncached or a stale copy resurrects keys wiped on another instance.
export const integrationsConfigStore: IntegrationsConfigStore = {
  get: getIntegrationsConfigFresh,
  set: setIntegrationsConfig,
};

/**
 * A store that writes only `key`, in one statement. The slice helpers read the whole blob, change one key and write
 * the whole blob back, so two writers on different keys lose each other's change; this writes just its own key.
 * (A plugin on the plain store can still overwrite this key with a stale copy of the blob.)
 */
export function integrationsKeyStore(key: string): IntegrationsConfigStore {
  return {
    get: getIntegrationsConfigFresh,
    async set(cfg) {
      const rows = await db
        .update(app)
        .set({
          integrationsConfig: sql`jsonb_set(coalesce(${app.integrationsConfig}, '{}'::jsonb), ARRAY[${key}]::text[], ${JSON.stringify((cfg as Record<string, unknown>)[key] ?? null)}::jsonb, true)`,
        })
        .where(sql`${app.id} = (select min(id) from app)`)
        .returning({ id: app.id });
      if (rows.length === 0) throw new Error("No app settings row to save the integration into");
      await settingsCache.evictAll();
    },
  };
}

/** Display-only: cached get. Never pass to a writer. */
export const integrationsConfigReadStore: IntegrationsConfigStore = {
  get: getIntegrationsConfig,
  set: setIntegrationsConfig,
};
