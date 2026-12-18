import { readJson } from "@foundry/commons/util/http";
import { problem } from "@foundry/routes";
import { updateCampaignAudienceSchema } from "@relay/engine";
import { updateCampaignAudience } from "@/lib/wire/campaign-routes.d1";
import { adminIdRoute } from "@/lib/notifications/admin-route";

export const POST = adminIdRoute(async (req, id) => {
  const parsed = await readJson(req, updateCampaignAudienceSchema);
  if (!parsed.success) return problem(400, parsed.error.issues[0]?.message ?? "Invalid request");
  return updateCampaignAudience(id, parsed.data.audience);
});
