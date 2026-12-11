import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";

/** What Relay sends the audience entrypoint for one page (relay docs: audience hook, "The request"). */
export type AudienceRequest = { type?: string; audience: string | null; cursor: string | null; limit: number };
export type HookRecipient = { email: string; firstName?: string; lastName?: string; consent: "implied"; consentAt: number };
export type AudiencePage = { recipients: HookRecipient[]; nextCursor: string | null };

export const ACTIVE_CUSTOMERS = "active_customers";
const MAX_PAGE = 500;
const EMPTY: AudiencePage = { recipients: [], nextCursor: null };

/** The kitchen's organisation, or null with none or several: Gharka has one Relay app and one key, so a second kitchen would share the first one's campaigns and customers. */
export async function soleOrganization(db: CrmDb): Promise<string | null> {
  const orgs = await db.all<{ id: string }>(sql`SELECT id FROM organizations LIMIT 2`);
  return orgs.length === 1 ? orgs[0]!.id : null;
}

/**
 * One page of the people Relay may email. Gharka has one Relay app, so a second kitchen sharing it would be
 * mailed the first one's customers: with more than one kitchen there is no audience until each has its own app.
 * Consent is implied by a purchase and dated from the customer's latest payment that was not refunded in full (Relay applies its 730-day rule);
 * a customer without one is left out. Unsubscribes are Relay's, so they are not checked here.
 */
export async function resolveAudience(db: CrmDb, request: AudienceRequest): Promise<AudiencePage> {
  if (request.audience !== ACTIVE_CUSTOMERS || (request.type !== undefined && request.type !== "audience.page")) return EMPTY;
  const org = await soleOrganization(db);
  if (!org) return EMPTY;
  const size = Math.min(Math.max(1, Math.floor(request.limit) || MAX_PAGE), MAX_PAGE);
  const rows = await db.all<{ id: string; name: string; email: string; consent_at: number }>(sql`
    SELECT id, name, email, consent_at FROM (
      SELECT c.id, c.name, c.email,
        (SELECT max(p.paid_at) FROM payments p WHERE p.customer_id = c.id AND p.organization_id = ${org} AND p.status = 'paid' AND p.refunded < p.amount) AS consent_at
      FROM customers c
      WHERE c.organization_id = ${org} AND coalesce(c.email, '') <> '' AND c.id > ${request.cursor ?? ""}
        AND EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.organization_id = ${org} AND o.status = 'active')
    ) WHERE consent_at IS NOT NULL ORDER BY id LIMIT ${size + 1}`);
  const page = rows.slice(0, size);
  return {
    recipients: page.map((r) => {
      const [first, ...rest] = r.name.trim().split(/\s+/);
      return { email: r.email, ...(first ? { firstName: first } : {}), ...(rest.length ? { lastName: rest.join(" ") } : {}), consent: "implied" as const, consentAt: r.consent_at };
    }),
    nextCursor: rows.length > size ? page.at(-1)!.id : null,
  };
}
