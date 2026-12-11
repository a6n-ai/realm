import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";

export const EMAIL_PAGE = 25;
export type EmailRow = {
  id: string;
  orderCustomer: string;
  email: string;
  event: string;
  status: string;
  createdAt: number;
  sentAt: number | null;
  error: string | null;
};

/** This kitchen's customer emails only: sign-in and invite mail never pass through the outbox. */
export async function listEmails(db: CrmDb, org: string, input: { q?: string; page: number }): Promise<{ rows: EmailRow[]; hasNext: boolean }> {
  const like = input.q ? `%${input.q.toLowerCase()}%` : null;
  const rows = await db.all<EmailRow>(sql`SELECT o.id, coalesce(c.name, '') AS orderCustomer, o.recipient_email AS email, o.event, o.status,
      o.created_at AS createdAt, o.sent_at AS sentAt, o.last_error AS error
    FROM relay_outbox o LEFT JOIN customers c ON c.id = o.recipient_id
    WHERE o.organization_id = ${org} ${like ? sql`AND (lower(c.name) LIKE ${like} OR lower(o.recipient_email) LIKE ${like})` : sql``}
    ORDER BY o.created_at DESC, o.rowid DESC LIMIT ${EMAIL_PAGE + 1} OFFSET ${(input.page - 1) * EMAIL_PAGE}`);
  return { rows: rows.slice(0, EMAIL_PAGE), hasNext: rows.length > EMAIL_PAGE };
}
