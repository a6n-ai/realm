import { parseIntegrationsConfig } from "@foundry/clover";
import { parsePaymentConfig, type PaymentConfig } from "@foundry/payments";
import { mergePaymentCatalog } from "@foundry/payments/providers";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { getPaymentConfigD1 } from "@/lib/settings/settings.d1";

export type { PaymentConfig };

/** NULL or garbage means no methods (simulated mode). */
export async function getPaymentConfig(db: Db): Promise<PaymentConfig> {
  return getPaymentConfigD1(db);
}

/** D1 has no process cache; identical to `getPaymentConfig`. */
export async function getPaymentConfigFresh(db: Db): Promise<PaymentConfig> {
  return getPaymentConfigD1(db);
}

export async function setPaymentConfig(db: Db, cfg: PaymentConfig): Promise<void> {
  const parsed = parsePaymentConfig(cfg);
  const [row] = await db.select({ id: s.app.id }).from(s.app).limit(1);
  if (row) {
    await db.update(s.app).set({ paymentConfig: parsed, updatedAt: Date.now() }).where(eq(s.app.id, row.id));
  } else {
    await db.insert(s.app).values({ ...APP_DEFAULTS, paymentConfig: parsed } as never);
  }
}

export async function ensurePaymentCatalog(db: Db): Promise<PaymentConfig> {
  const cfg = await getPaymentConfig(db);
  const hadManual = cfg.methods.some((m) => m.id === "manual");
  const [row] = await db.select({ cfg: s.app.integrationsConfig }).from(s.app).limit(1);
  const integrations = parseIntegrationsConfig(row?.cfg ?? undefined);
  const installed = Object.entries(integrations)
    .filter(([, v]) => (v as { installed?: boolean } | null)?.installed)
    .map(([k]) => k);
  const merged = mergePaymentCatalog(cfg, installed);
  const methods = merged.methods
    .filter((m) => m.id !== "manual")
    .map((m) => (m.id === "cash" && hadManual ? { ...m, enabled: true } : m));
  const next: PaymentConfig = { ...merged, methods };
  const unchanged =
    next.methods.length === cfg.methods.length &&
    next.methods.every((m, i) => {
      const prev = cfg.methods[i];
      return prev && prev.id === m.id && prev.enabled === m.enabled && prev.label === m.label;
    });
  if (unchanged) return cfg;
  await setPaymentConfig(db, next);
  return next;
}
