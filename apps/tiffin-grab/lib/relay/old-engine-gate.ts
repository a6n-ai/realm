import { AppError } from "@foundry/commons";
import { cfEnv } from "@/lib/runtime/cf-env";
import { campaignBrand } from "./campaign-brand";
import { brandOfSite, campaignsOnRelay, embedMode } from "./embed-flag";

export class OldEngineClosedError extends AppError {
  constructor() {
    super("Campaigns for this brand now go through Relay. If the Relay screens do not show, ask an admin to finish the setup.", 409);
  }
}

// Node scripts and tests have no Worker to read the flag from; the Worker always does, so this never opens a deployed brand.
const flag = (): string | undefined => {
  try {
    return cfEnv().CAMPAIGNS_ON_RELAY;
  } catch {
    return undefined;
  }
};

/** Every old-engine path that creates or sends a campaign calls this with the brand it would act for (null is TiffinGrab). */
export function assertOldEngineOpen(brand: string | null | undefined): void {
  if (campaignsOnRelay(flag(), brandOfSite(brand))) throw new OldEngineClosedError();
}

/** For a path that acts on an existing campaign: its brand is read now, because a draft can be re-branded after it is made. */
export async function assertCampaignOldEngineOpen(publicId: string): Promise<void> {
  if (embedMode(flag()) === "off") return;
  const row = await campaignBrand(publicId);
  if (row) assertOldEngineOpen(row.brand);
}
