import { completeCampaign } from "@/lib/wire/campaign-routes.d1";
import { adminIdRoute } from "@/lib/notifications/admin-route";

export const POST = adminIdRoute((_req, id) => completeCampaign(id));
