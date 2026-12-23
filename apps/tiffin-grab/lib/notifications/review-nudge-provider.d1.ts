import type { EmailMessage, EmailProvider } from "@relay/email";
import type { Db } from "@/db/d1/client";
import { commit } from "@/lib/menu/batch.d1";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";

/**
 * dispatchReviewNudge renders the email and calls send(); this queues it to Relay (relay_outbox) so nudges get Logs and suppression like
 * other mail. The review_nudge template is a passthrough: copy lives in nudge-email.ts.
 */
export function reviewNudgeEmailProviderD1(db: Db, fx: { now?: number } = {}): EmailProvider {
  return {
    name: "review-nudge-outbox",
    async send(message: EmailMessage) {
      const to = Array.isArray(message.to) ? message.to[0]! : message.to;
      const stmts = await noticeStatementsD1(db, {
        event: "review_nudge",
        recipientEmail: to.email,
        title: message.subject,
        body: "",
        kind: "transactional",
        data: { subject: message.subject, html: message.html ?? "", text: message.text ?? "" },
      }, { now: fx.now });
      await commit(db, stmts, () => new Error("unreachable"));
      return { providerMessageId: "queued", provider: "review-nudge-outbox" };
    },
  };
}
