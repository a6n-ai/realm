import type { EmailProvider, EmailMessage } from "@relay/email";
import { db } from "@/db/client";
import { enqueueNotification } from "@/lib/notifications/enqueue";

/**
 * dispatchReviewNudge renders the email and calls send(); this enqueues it so nudges get Logs and suppression like
 * other mail. The review_nudge template is a passthrough: copy lives in nudge-email.ts.
 */
export function reviewNudgeEmailProvider(): EmailProvider {
  return {
    name: "review-nudge-outbox",
    async send(message: EmailMessage) {
      const to = Array.isArray(message.to) ? message.to[0] : message.to;
      await db.transaction((tx) =>
        enqueueNotification(tx, {
          event: "review_nudge",
          recipientEmail: to.email,
          title: message.subject,
          body: "",
          channels: ["email"],
          kind: "transactional",
          data: { subject: message.subject, html: message.html ?? "", text: message.text ?? "" },
        }),
      );
      return { providerMessageId: "queued", provider: "review-nudge-outbox" };
    },
  };
}
