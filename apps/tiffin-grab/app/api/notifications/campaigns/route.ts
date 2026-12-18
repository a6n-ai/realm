import { readJson } from "@foundry/commons/util/http";
import { problem } from "@foundry/routes";
import { createCampaignSchema } from "@relay/engine";
import { createCampaign, listCampaigns } from "@/lib/wire/campaign-routes.d1";
import { adminRoute } from "@/lib/notifications/admin-route";
import { assertOldEngineOpen } from "@/lib/relay/old-engine-gate.d1";
const schema = createCampaignSchema(["email", "in_app", "sms", "whatsapp"]);

export const GET = adminRoute(() => listCampaigns());

export const POST = adminRoute(async (req) => {
  const parsed = await readJson(req, schema);
  if (!parsed.success) return problem(400, parsed.error.issues[0]?.message ?? "Invalid request");
  assertOldEngineOpen(parsed.data.brand ?? null);
  // Always a draft: scheduling goes through /schedule, which runs the checklist and rejects past times.
  return createCampaign({ ...parsed.data, scheduledAt: null });
});
