import { deleteContactList } from "@/lib/wire/campaign-routes.d1";
import { adminIdRoute } from "@/lib/notifications/admin-route";

export const DELETE = adminIdRoute((_req, id) => deleteContactList(id));
