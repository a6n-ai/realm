import { AppError } from "@foundry/commons";
import { cfEnv } from "@/lib/runtime/cf-env";
import { brandOfSite, campaignsOnRelay } from "./embed-flag";

export class OldEngineClosedError extends AppError {
  constructor() {
    super("Campaigns for this brand now go through Relay. If the Relay screens do not show, ask an admin to finish the setup.", 409);
  }
}

// Node scripts and tests have no Worker to read the flag from; the Worker always does, so this never opens a deployed brand.
export const flag = (): string | undefined => {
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
