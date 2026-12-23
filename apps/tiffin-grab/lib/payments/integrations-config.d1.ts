import { parseIntegrationsConfig, type IntegrationsConfig, type IntegrationsConfigStore } from "@foundry/clover";
import { ValidationError } from "@foundry/commons";
import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";

export type { IntegrationsConfig, IntegrationsConfigStore };

/** Non-payment plugins (Clover, Stripe, Google, …) — uncached on D1; server-only because secrets/envelopes live here. */
export async function getIntegrationsConfig(db: Db): Promise<IntegrationsConfig> {
  const [row] = await db.select({ cfg: s.app.integrationsConfig }).from(s.app).limit(1);
  return parseIntegrationsConfig(row?.cfg ?? undefined);
}

export async function installedPlugins(db: Db): Promise<string[]> {
  const integrations = await getIntegrationsConfig(db);
  return Object.entries(integrations)
    .filter(([, v]) => (v as { installed?: boolean } | null)?.installed)
    .map(([k]) => k);
}

export async function isInstalled(db: Db, key: string): Promise<boolean> {
  const entry = (await getIntegrationsConfig(db))[key] as { installed?: boolean } | null | undefined;
  return entry?.installed === true;
}

/** An integration that is off gets no call: run `fn` only when `key` is installed, else return `off`. */
export async function whenInstalled<T>(db: Db, key: string, fn: () => Promise<T>, off: T): Promise<T> {
  return (await isInstalled(db, key)) ? fn() : off;
}

/** D1 has no process cache; identical to `getIntegrationsConfig`. */
export async function getIntegrationsConfigFresh(db: Db): Promise<IntegrationsConfig> {
  return getIntegrationsConfig(db);
}

export async function setIntegrationsConfig(
  db: Db,
  cfg: IntegrationsConfig,
  actorId: string | null = null,
): Promise<void> {
  const parsed = parseIntegrationsConfig(cfg);
  const now = Date.now();
  const [row] = await db.select({ id: s.app.id }).from(s.app).limit(1);
  if (row) {
    await db
      .update(s.app)
      .set({ integrationsConfig: parsed, updatedAt: now, updatedBy: actorId } as never)
      .where(eq(s.app.id, row.id));
  } else {
    await db
      .insert(s.app)
      .values({ ...APP_DEFAULTS, integrationsConfig: parsed, createdBy: actorId, updatedBy: actorId } as never);
  }
}

/** Atomic single-key write: only stamps `stripe.lastEventAt` when `stripe` already exists as an object. */
export async function touchStripeLastEventAt(
  db: Db,
  at: number,
  actorId: string | null = null,
): Promise<void> {
  await db.run(
    sql`UPDATE app SET integrations_config = json_set(integrations_config, '$.stripe.lastEventAt', ${at}), updated_at = ${Date.now()}, updated_by = ${actorId} WHERE json_type(integrations_config, '$.stripe') = 'object'`,
  );
}

export function integrationsConfigStore(db: Db, actorId: string | null = null): IntegrationsConfigStore {
  return {
    get: () => getIntegrationsConfigFresh(db),
    set: (cfg) => setIntegrationsConfig(db, cfg, actorId),
  };
}

/**
 * A store that writes only `key`, in one statement, so two writers on different keys do not overwrite
 * each other's changes.
 */
export function integrationsKeyStore(
  db: Db,
  key: string,
  actorId: string | null = null,
): IntegrationsConfigStore {
  if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new ValidationError(`Invalid integration key: ${key}`);
  const path = `$."${key}"`;
  return {
    get: () => getIntegrationsConfigFresh(db),
    async set(cfg) {
      const raw = (cfg as Record<string, unknown>)[key];
      const valJson = JSON.stringify(raw === undefined ? null : raw);
      const rows = await db
        .update(s.app)
        .set({
          integrationsConfig: sql`json_set(coalesce(${s.app.integrationsConfig}, '{}'), ${path}, json(${valJson}))`,
          updatedAt: Date.now(),
          updatedBy: actorId,
        } as never)
        .where(sql`${s.app.id} = (select id from app order by created_at, id limit 1)`)
        .returning({ id: s.app.id });
      if (rows.length === 0) throw new Error("No app settings row to save the integration into");
    },
  };
}

export function integrationsConfigReadStore(db: Db): IntegrationsConfigStore {
  return {
    get: () => getIntegrationsConfig(db),
    set: (cfg) => setIntegrationsConfig(db, cfg),
  };
}
