import { db } from "@/db/client";
import { resolveSegment } from "@/lib/campaigns/segment";
import { notificationTables, usersRef } from "@/lib/notifications/tables";

export const campaignDeps = { db, tables: notificationTables, users: usersRef, resolveSegment };
