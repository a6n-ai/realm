import { z } from "zod";
import type { RelayClient, RelayMember, RelayMemberInput } from "./client";

export type Person = { email?: string | null; phone?: string | null; name?: string | null };

export const IMPORT_MAX = 1000;
export const REPLACE_MAX = 10_000;
const NAME_MAX = 80;
// The same test Relay runs: one address it dislikes refuses the whole call.
const emailSchema = z.string().trim().toLowerCase().max(254).email();

// Customers are in Canada, so a bare 10-digit number is +1. Any other number needs its own country code.
export function relayPhone(raw: string | null | undefined): string | undefined {
  const text = (raw ?? "").replace(/[\s().-]/g, "");
  if (/^\+[1-9]\d{6,14}$/.test(text)) return text;
  const local = text.replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(local) ? `+1${local}` : undefined;
}

/** Null when neither the email nor the phone is one Relay takes. The yes is for email, so a phone alone carries no date. */
export function toMember({ email: rawEmail, phone: rawPhone, name }: Person, consentAt: number, now = Date.now()): RelayMemberInput | null {
  const parsed = emailSchema.safeParse(rawEmail ?? "");
  const email = parsed.success ? parsed.data : undefined;
  const phone = relayPhone(rawPhone);
  if (!email && !phone) return null;
  const [first = "", ...rest] = (name ?? "").trim().split(/\s+/);
  const lastName = rest.join(" ").slice(0, NAME_MAX);
  return {
    ...(email ? { email, consentAt: Math.min(consentAt, now) } : {}),
    ...(phone ? { phone } : {}),
    ...(first ? { firstName: first.slice(0, NAME_MAX) } : {}),
    ...(lastName ? { lastName } : {}),
  };
}

export const memberName = (m: Pick<RelayMember, "firstName" | "lastName">): string | null =>
  [m.firstName, m.lastName].filter(Boolean).join(" ") || null;

const slices = <T>(xs: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));

/**
 * Relay leaves out a person whose phone already belongs to someone else. Their email still matters more than the phone,
 * so those chunks go again without phones: people already added count as existing, the rest get in by email.
 */
export async function importPeople(
  relay: Pick<RelayClient, "importMembers">,
  listId: string,
  members: RelayMemberInput[],
): Promise<{ added: number; suppressed: number; conflicts: number }> {
  const total = { added: 0, suppressed: 0, conflicts: 0 };
  for (const rows of slices(members, IMPORT_MAX)) {
    const first = await relay.importMembers(listId, rows);
    total.added += first.added;
    total.suppressed += first.suppressed;
    if (first.conflicts === 0) continue;
    const byEmail = rows.flatMap(({ phone, ...m }) => (m.email && phone ? [m] : []));
    const again = byEmail.length ? await relay.importMembers(listId, byEmail) : { added: 0, suppressed: 0, conflicts: 0 };
    total.added += again.added;
    total.suppressed += again.suppressed;
    total.conflicts += Math.max(0, first.conflicts - again.added - again.suppressed);
  }
  return total;
}
