import { BRAND_NAME } from "@/lib/brand";

export const DEFAULT_GRANT_REASON = "Staff gift";

export const SUBJECT = `You've got {{wallet.coins}} ${BRAND_NAME} coins`;
export const BODY = "{{wallet.reason}} — we've added {{wallet.coins}} coins to your wallet. Use them at checkout on your next plan.";

// Only wallet tokens are filled here; campaign merge tokens ({{contact.first_name|there}}) must reach the editor untouched.
export const fillWalletTokens = (t: string, coins: number, reason: string) =>
  t.replace(/\{\{\s*wallet\.(coins|reason)\s*(?:\|[^}]*)?\}\}/g, (_m, k: string) => (k === "coins" ? String(coins) : reason));

/** Rendered title/body for the outbox row; a saved wallet_credited template overrides them at render time. */
export function walletCreditedDefaults(coins: number, reason: string) {
  return { title: fillWalletTokens(SUBJECT, coins, reason), body: fillWalletTokens(BODY, coins, reason) };
}
