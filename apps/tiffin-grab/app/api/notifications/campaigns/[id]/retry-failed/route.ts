import { retryFailedCampaign } from "@/lib/wire/campaign-routes.d1";
import { adminIdRoute } from "@/lib/notifications/admin-route";

export const POST = adminIdRoute((_req, id) => retryFailedCampaign(id),
  { perm: { notification: ["send"] }, signal: (result) => result.requeued > 0 },
);
