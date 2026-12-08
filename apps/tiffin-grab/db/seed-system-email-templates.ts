/**
 * notification_template row for "review_nudge". A pure passthrough: @foundry/google-reviews' nudge-email.ts
 * already renders subject, html and text.
 *
 * Run:
 *   DATABASE_URL="$DIRECT_DATABASE_URL" tsx apps/tiffin-grab/db/seed-system-email-templates.ts
 */
import { db } from "./client";
import { notificationTemplate } from "./schema";
import { seedWalletCreditedTemplates } from "../lib/notifications/wallet-credited-template";

async function main() {
  await db
    .insert(notificationTemplate)
    .values({
      event: "review_nudge" as never,
      channel: "email",
      locale: "en",
      subject: "{{subject}}",
      body: "{{html}}",
      html: "{{html}}",
      text: "{{text}}",
      enabled: true,
    })
    .onConflictDoNothing({
      target: [notificationTemplate.event, notificationTemplate.channel, notificationTemplate.locale],
    });
  console.log("seeded: review_nudge");
  await seedWalletCreditedTemplates(db);
  console.log("seeded: wallet_credited (missing rows only)");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
