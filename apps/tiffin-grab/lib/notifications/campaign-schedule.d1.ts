import type { Db } from "@/db/d1/client";
import { dueCampaigns } from "./engine/campaign.d1";

export function dueScheduledCampaignIds(db: Db, now = Date.now()): Promise<string[]> {
  return dueCampaigns(db, now);
}
