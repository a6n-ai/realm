import { sql, type SQL } from "drizzle-orm";
import { NOTIFICATION_OUTCOMES, type NotificationOutcome } from "./outcome.pure";
import { notificationOutbox } from "@/db/d1/schema";

export { NOTIFICATION_OUTCOMES, parseNotificationOutcome, notificationLogsHref, type NotificationOutcome } from "./outcome.pure";

const skipped = sql`${notificationOutbox.status} = 'sent' and ${notificationOutbox.lastError} like 'skipped%'`;

export function notificationOutcomeWhere(outcome: NotificationOutcome): SQL {
  switch (outcome) {
    case "delivered":
      return sql`${notificationOutbox.status} = 'sent' and not coalesce(${notificationOutbox.lastError} like 'skipped%', false)`;
    case "skipped":
      return skipped;
    case "failed":
      return sql`${notificationOutbox.status} = 'failed'`;
    case "inflight":
      return sql`${notificationOutbox.status} not in ('sent', 'failed')`;
    default: {
      const unreachable: never = outcome;
      return unreachable;
    }
  }
}
