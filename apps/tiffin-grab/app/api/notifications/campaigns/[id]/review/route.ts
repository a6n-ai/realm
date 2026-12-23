import { problem } from "@foundry/routes";
import { footerConfigured, reviewCampaign } from "@/lib/wire/campaign-routes.d1";
import { adminIdRoute } from "@/lib/notifications/admin-route";

/** What the Review step shows; the send and schedule routes enforce the same checklist. */
export const GET = adminIdRoute(async (_req, id) =>
    (await reviewCampaign(id, { footerConfigured: await footerConfigured() })) ?? problem(404, "Campaign not found"));
