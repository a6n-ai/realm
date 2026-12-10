import { readBody } from "@foundry/commons/util/http";
import { problem } from "@foundry/routes";
import { scheduleCampaign, zonedLocalToEpoch } from "@relay/engine";
import { staleGroupsForCampaign } from "@/lib/customer-groups/customer-groups.service";
import { adminIdRoute } from "@/lib/notifications/admin-route";
import { footerConfigured } from "@/lib/notifications/campaign-config";
import { scheduleCampaignWake } from "@/lib/runtime/workflow-wake";
import { getAppSettings } from "@/lib/settings";
import { campaignDeps } from "@/lib/notifications/deps";
import { assertCampaignOldEngineOpen } from "@/lib/relay/old-engine-gate";

/** `{ localDateTime: "YYYY-MM-DDTHH:mm" | null }` in the app-settings timezone; null unschedules. */
export const POST = adminIdRoute(async (req, id) => {
  const body = await readBody<{ localDateTime?: unknown } | null>(req);
  let scheduledAt: number | null = null;
  if (body?.localDateTime != null) {
    const { timezone } = await getAppSettings();
    scheduledAt = zonedLocalToEpoch(String(body.localDateTime), timezone);
    if (scheduledAt === null) return problem(400, "Pick a date and time");
  }
  if (scheduledAt !== null) {
    await assertCampaignOldEngineOpen(id);
    const stale = await staleGroupsForCampaign(id);
    if (stale.length) return problem(409, `Customer group list could not be refreshed (${stale.join(", ")}). Try again before sending.`);
  }
  const result = await scheduleCampaign(campaignDeps, id, scheduledAt, { footerConfigured: await footerConfigured() });
  if ("error" in result) {
    const items = result.blocking?.length ? `: ${result.blocking.map((b) => b.message).join(" ")}` : "";
    return problem(result.status, `${result.error}${items}`);
  }
  if (result.scheduledAt) await scheduleCampaignWake(result.scheduledAt);
  return result;
}, { perm: { notification: ["send"] } });
