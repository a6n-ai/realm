import type { Channel } from "@relay/engine";

export type LoadUser = (
  id: string,
) => Promise<{ email: string | null; phone: string | null; locale: string } | undefined>;

/**
 * Address resolution, factored out so it is testable without a database.
 * The literal column wins over the user row: for an imported contact there is
 * no user row at all, and for a user whose address changed after the row was
 * queued the stored address is the one consent was given for.
 */
export async function resolveRecipientAddress(
  row: { recipientId: string | null; recipientEmail: string | null; recipientPhone: string | null },
  channel: Channel,
  loadUser: LoadUser,
): Promise<{ address: string; locale: string } | null> {
  const literal = channel === "email" ? row.recipientEmail : row.recipientPhone;
  if (literal) return { address: literal, locale: "en" };
  if (row.recipientId === null) return null;
  const user = await loadUser(row.recipientId);
  const address = channel === "email" ? user?.email : user?.phone;
  if (!address) return null;
  return { address, locale: user?.locale ?? "en" };
}

export function payloadParts(payload: Record<string, unknown>) {
  const p = payload as {
    href?: string | null;
    vars?: Record<string, unknown>;
    attachments?: { filename: string; url: string; contentType: string }[];
  };
  return { href: p.href ?? null, vars: p.vars ?? {}, attachments: p.attachments ?? [] };
}

/** Memo whose entries expire after `ttlMs`; a failed load is dropped so the next call retries. */
export function memoFor(ttlMs: number) {
  const memo = new Map<string, { at: number; value: Promise<unknown> }>();
  return <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
    const value = load();
    memo.set(key, { at: Date.now(), value });
    value.catch(() => memo.delete(key));
    return value;
  };
}

export interface TemplateRow {
  channel: string;
  locale: string;
  subject: string;
  body: string | null;
  html: string | null;
  text: string | null;
  providerTemplateId: string | null;
  enabled: boolean;
  attachments?: { filename: string; url: string; contentType: string }[];
}

export function pickTemplate(rows: TemplateRow[], channel: string, locale: string): TemplateRow | null {
  const enabled = rows.filter((r) => r.channel === channel && r.enabled);
  return enabled.find((r) => r.locale === locale) ?? enabled.find((r) => r.locale === "en") ?? null;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function escapeVars(v: unknown): unknown {
  if (typeof v === "string") return escapeHtml(v);
  if (typeof v === "number" || typeof v === "boolean" || v == null) return v;
  if (Array.isArray(v)) return v.map(escapeVars);
  if (typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, escapeVars(x)]));
  return escapeHtml(String(v));
}

export const htmlVars = (vars: Record<string, unknown>) => escapeVars(vars) as Record<string, unknown>;
