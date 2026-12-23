import { findMethod, parsePaymentConfig } from "@foundry/payments";
import type { CrmDb } from "../../db/client";
import { integrationsStore } from "./store";

// Its own key: the Payments plugin keeps install state under "payments".
const KEY = "paymentConfig";

/** Off until a kitchen turns it on: unlike the @foundry/payments seed, nothing may be ordered before launch by default. */
export async function codEnabled(db: CrmDb, org: string): Promise<boolean> {
  const blob = await integrationsStore(db, org).get();
  return findMethod(parsePaymentConfig(blob[KEY]), "cash")?.enabled ?? false;
}

export async function setCod(db: CrmDb, org: string, enabled: boolean): Promise<void> {
  const store = integrationsStore(db, org);
  const blob = await store.get();
  const config = parsePaymentConfig(blob[KEY]);
  const cash = { id: "cash", kind: "manual" as const, label: "Cash on delivery", taxes: [], enabled };
  await store.set({ ...blob, [KEY]: { ...config, methods: [...config.methods.filter((m) => m.id !== "cash"), cash] } });
}
