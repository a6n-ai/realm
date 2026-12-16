import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { DEFAULT_GRANT_REASON, fillWalletTokens as fill, walletCreditedDefaults } from "./wallet-credited-template.pure";

export { DEFAULT_GRANT_REASON, walletCreditedDefaults };

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Subject + HTML for a group coin email: the same wallet_credited copy a single-customer grant sends.
 * Prefers the saved email template, then the in-app one, then the enqueue defaults.
 */
export async function walletCreditedEmailDraft(db: Db, coins: number, reason: string): Promise<{ subject: string; html: string }> {
  const t = s.notificationTemplate;
  const rows = await db.select().from(t).where(and(eq(t.event, "wallet_credited" as never), eq(t.locale, "en"), eq(t.enabled, true)));
  const email = rows.find((r) => r.channel === "email" && (r.html || r.body));
  const inApp = rows.find((r) => r.channel === "in_app" && r.body);
  if (email) {
    return { subject: fill(email.subject, coins, reason), html: fill((email.html ?? email.body)!, coins, esc(reason)) };
  }
  const copy = inApp ? { title: inApp.subject, body: inApp.body! } : walletCreditedDefaults(coins, reason);
  const paragraphs = fill(copy.body, coins, reason).split(/\n{2,}/).map((p) => `<p>${esc(p.trim())}</p>`);
  return { subject: fill(copy.title, coins, reason), html: `<p>Hi {{contact.first_name|there}},</p>${paragraphs.join("")}` };
}
