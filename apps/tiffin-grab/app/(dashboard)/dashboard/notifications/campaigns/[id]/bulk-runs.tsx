import { campaignRuns } from "@/lib/notifications/campaigns.page-data";
import { BulkRunsList } from "./bulk-runs-list";

export async function BulkRuns({ campaignId, timeZone }: { campaignId: bigint; timeZone: string }) {
  return <BulkRunsList runs={await campaignRuns(campaignId)} timeZone={timeZone} />;
}
