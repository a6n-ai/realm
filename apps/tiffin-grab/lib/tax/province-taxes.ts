import { settingsCache, saveSetting } from "@/lib/settings";
import { db } from "@/db/client";
import { app } from "@/db/schema";
import { assertProvinceTaxes, type ProvinceTaxes } from "./province-taxes.pure";

/** Admin overrides for provincial sales tax rates; provinces absent here fall
 *  back to DEFAULT_PROVINCE_TAXES. */
export async function getProvinceTaxes(): Promise<ProvinceTaxes> {
  return settingsCache.getOrSet("provinceTaxes", async () => {
    const [row] = await db.select({ v: app.provinceTaxes }).from(app).limit(1);
    return row?.v ?? {};
  });
}

export async function setProvinceTaxes(taxes: ProvinceTaxes): Promise<void> {
  assertProvinceTaxes(taxes);
  await saveSetting({ provinceTaxes: taxes });
}
