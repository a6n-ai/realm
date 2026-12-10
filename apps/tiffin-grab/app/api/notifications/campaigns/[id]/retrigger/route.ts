import { z } from "zod";
import { problem } from "@foundry/routes";
import { retriggerCampaign } from "@relay/engine";
import { adminIdRoute } from "@/lib/notifications/admin-route";
import { campaignDeps } from "@/lib/notifications/deps";
import { assertCampaignOldEngineOpen } from "@/lib/relay/old-engine-gate";
const schema = z.object({ listIds: z.array(z.string()).optional() });

export const POST = adminIdRoute(async (req, id) => {
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return problem(400, "Invalid request");
  const { listIds } = parsed.data;
  if (listIds?.length) await assertCampaignOldEngineOpen(id);
  return retriggerCampaign(campaignDeps, id, { listIds });
},
  { perm: { notification: ["send"] }, signal: () => true },
);
