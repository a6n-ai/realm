import { db } from "@/db/d1/client";
import { recordCampaignEvent } from "@/lib/notifications/engine/campaign-stats.d1";
import { signalOutbox } from "@/lib/notifications/outbox-signal";
import { suppressEmailRecipient } from "@/lib/notifications/suppression.d1";

/**
 * Apply one SES feedback event: permanent bounce or complaint suppresses the
 * email channel for each affected recipient. Transient bounces and everything
 * else are ignored. Exported for tests (bypasses SNS signature verification).
 *
 * Lives outside the route module: Next's webpack build rejects extra exports
 * from `route.ts`.
 */
export async function processSesEvent(messageJson: string): Promise<void> {
  const event = JSON.parse(messageJson) as {
    eventType?: string;
    notificationType?: string;
    mail?: { messageId?: string };
    bounce?: { bounceType?: string; bouncedRecipients?: { emailAddress: string }[] };
    complaint?: { complainedRecipients?: { emailAddress: string }[] };
  };
  const type = event.eventType ?? event.notificationType;

  if (type === "Bounce" && event.bounce?.bounceType === "Permanent") {
    for (const r of event.bounce.bouncedRecipients ?? []) {
      await suppressEmailRecipient(db, r.emailAddress, "SES hard bounce", { signal: signalOutbox });
    }
  } else if (type === "Complaint") {
    for (const r of event.complaint?.complainedRecipients ?? []) {
      await suppressEmailRecipient(db, r.emailAddress, "SES complaint", { signal: signalOutbox });
    }
  }

  // Campaign stats. Attribution rides the provider message id already stamped
  // on the outbox row, so no tracking pixel of our own is needed. A
  // transactional send has no campaign and falls through as a no-op.
  const messageId = event.mail?.messageId;
  const counted: Record<string, string> = {
    Delivery: "delivered",
    Open: "opened",
    Click: "clicked",
    Bounce: "bounced",
    Complaint: "complained",
    DeliveryDelay: "delayed",
    Reject: "rejected",
    "Rendering Failure": "render_failed",
  };
  const counter = type ? counted[type] : undefined;
  if (messageId && counter) await recordCampaignEvent(db, messageId, counter);
}
