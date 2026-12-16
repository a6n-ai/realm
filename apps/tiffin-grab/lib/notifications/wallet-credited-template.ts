import { notificationTemplate } from "../../db/schema";
import { emailBaseUrl } from "@/lib/runtime/env";
import { BODY, SUBJECT } from "./wallet-credited-template.pure";

export { DEFAULT_GRANT_REASON, fillWalletTokens, walletCreditedDefaults } from "./wallet-credited-template.pure";

type SeedDb = Pick<typeof import("../../db/client").db, "insert">;

/** Inserts the in_app + email wallet_credited rows when missing; never overwrites staff edits. */
export async function seedWalletCreditedTemplates(db: SeedDb): Promise<void> {
  const base = { event: "wallet_credited" as never, locale: "en" as const, enabled: true };
  const url = `${emailBaseUrl()}/me/wallet`;
  const html = `<p>Hi {{contact.first_name|there}},</p><p>${BODY}</p><p><a href="${url}">View your wallet</a></p>`;
  await db
    .insert(notificationTemplate)
    .values([
      { ...base, channel: "in_app" as const, subject: SUBJECT, body: BODY },
      { ...base, channel: "email" as const, subject: SUBJECT, body: html, html, text: `${BODY}\n\n${url}` },
    ])
    .onConflictDoNothing({ target: [notificationTemplate.event, notificationTemplate.channel, notificationTemplate.locale] });
}
