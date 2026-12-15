import { campaignBrand } from "./campaign-brand";
import { embedMode } from "./embed-flag";
import { assertOldEngineOpen, flag } from "./old-engine-gate.pure";

export { OldEngineClosedError, assertOldEngineOpen } from "./old-engine-gate.pure";

/** For a path that acts on an existing campaign: its brand is read now, because a draft can be re-branded after it is made. */
export async function assertCampaignOldEngineOpen(publicId: string): Promise<void> {
  if (embedMode(flag()) === "off") return;
  const row = await campaignBrand(publicId);
  if (row) assertOldEngineOpen(row.brand);
}
