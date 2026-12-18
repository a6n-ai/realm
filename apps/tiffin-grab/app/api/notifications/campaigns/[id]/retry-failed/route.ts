import { retryFailedCampaign } from "@relay/engine";
import { db } from "@/db/d1/client";
import { adminIdRoute } from "@/lib/notifications/admin-route";
import { notificationTables } from "@/lib/notifications/tables";

export const POST = adminIdRoute((_req, id) => retryFailedCampaign({ db, tables: notificationTables }, id),
  { perm: { notification: ["send"] }, signal: (result) => result.requeued > 0 },
);
