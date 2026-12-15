import { normalizeAddress } from "@foundry/commons";
import { marketingConsentBlockReason, type AudienceBreakdown, type AudienceDef } from "@relay/engine";
import { isEmailAddress } from "./suppression.pure";

export interface Recipient {
  userId?: string;
  email?: string;
  phone?: string;
  name?: string;
  vars?: Record<string, string>;
}

/** Defaults to CA so existing callers keep CASL purchase expiry. */
export function isConsentValid(
  source: string,
  consentAt: number,
  now: number,
  country = "CA",
): boolean {
  return marketingConsentBlockReason({
    country,
    consentSource: source,
    consentAt,
    now,
  }) === null;
}

/**
 * Collapse duplicates by normalized address. An entry with a user id wins,
 * because a known customer carries preferences and a locale that a bare list
 * row does not — but the list row's merge vars are kept, since that is the only
 * place they exist.
 */
export function dedupeRecipients(input: Recipient[]): Recipient[] {
  const byKey = new Map<string, Recipient>();
  for (const r of input) {
    const key = normalizeAddress(r.email ?? r.phone ?? "");
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...r, email: r.email ? normalizeAddress(r.email) : undefined });
      continue;
    }
    byKey.set(key, {
      ...existing,
      userId: existing.userId ?? r.userId,
      name: existing.name ?? r.name,
      vars: { ...(r.vars ?? {}), ...(existing.vars ?? {}) },
    });
  }
  return [...byKey.values()];
}

export function classifyAudience(input: {
  candidates: Recipient[];
  /** Members of lists whose implied consent lapsed — excluded before they became candidates. */
  lapsedListMembers: number;
  /** List members already stamped unsubscribed — also never candidates. */
  unsubscribedListMembers: number;
  suppressions: { address: string; reason: string }[];
}): { recipients: Recipient[]; breakdown: AudienceBreakdown } {
  const valid = input.candidates.filter(
    (r) => normalizeAddress(r.email ?? r.phone ?? "") && (!r.email || isEmailAddress(r.email.trim()) || !!r.phone),
  );
  const invalid = input.candidates.length - valid.length;
  const deduped = dedupeRecipients(valid);
  const duplicates = valid.length - deduped.length;

  const reasonByAddress = new Map(input.suppressions.map((s) => [normalizeAddress(s.address), s.reason]));
  // Presence decides, not the text: a row with an empty reason still suppresses.
  const reasonFor = (address?: string) => {
    const key = address ? normalizeAddress(address) : "";
    return key && reasonByAddress.has(key) ? reasonByAddress.get(key)! : undefined;
  };
  let unsubscribed = input.unsubscribedListMembers;
  let suppressed = 0;
  const recipients = deduped.filter((r) => {
    const reason = reasonFor(r.email) ?? reasonFor(r.phone);
    if (reason === undefined) return true;
    if (reason === "unsubscribe") unsubscribed += 1;
    else suppressed += 1;
    return false;
  });

  return {
    recipients,
    breakdown: {
      eligible: recipients.length,
      excluded: { unsubscribed, suppressed, noConsent: input.lapsedListMembers, invalid, duplicates },
    },
  };
}

// requireVerifiedPhone only narrows: a segment without an order rule would match every customer.
export const hasOrderRule = (segment: NonNullable<AudienceDef["segment"]>) =>
  !!(segment.minOrderCount || segment.minTotalSpend || segment.lastOrderAfter || segment.lastOrderBefore);
