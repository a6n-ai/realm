import type { Db } from "@/db/d1/client";
import { campaignBrand } from "./campaign-brand.d1";
import { embedMode } from "./embed-flag";
import { assertOldEngineOpen, flag } from "./old-engine-gate.pure";

export { OldEngineClosedError, assertOldEngineOpen } from "./old-engine-gate.pure";

/** For a path that acts on an existing campaign: its brand is read now, because a draft can be re-branded after it is made. */
export async function assertCampaignOldEngineOpen(db: Db, id: string): Promise<void> {
  if (embedMode(flag()) === "off") return;
  const row = await campaignBrand(db, id);
  if (row) assertOldEngineOpen(row.brand);
}
