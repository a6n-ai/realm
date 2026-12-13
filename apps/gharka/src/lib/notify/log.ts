import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { pageAt } from "../paging";
import type { EmailListInput } from "./schemas";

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
export async function listEmails(db: CrmDb, org: string, input: EmailListInput): Promise<{ rows: EmailRow[]; page: number; pages: number }> {
  const like = input.q ? `%${input.q.toLowerCase()}%` : null;
  const from = sql`FROM relay_outbox o LEFT JOIN customers c ON c.id = o.recipient_id
    WHERE o.organization_id = ${org}
      ${input.status ? sql`AND o.status = ${input.status}` : sql``}
      ${input.event ? sql`AND o.event = ${input.event}` : sql``}
      ${like ? sql`AND (lower(c.name) LIKE ${like} OR lower(o.recipient_email) LIKE ${like})` : sql``}`;
  const [n] = await db.all<{ n: number }>(sql`SELECT count(*) AS n ${from}`);
  const { page, pages, offset } = pageAt(n!.n, input.page, EMAIL_PAGE);
  const rows = await db.all<EmailRow>(sql`SELECT o.id, coalesce(c.name, '') AS orderCustomer, o.recipient_email AS email, o.event, o.status,
      o.created_at AS createdAt, o.sent_at AS sentAt, o.last_error AS error
    ${from} ORDER BY o.created_at DESC, o.rowid DESC LIMIT ${EMAIL_PAGE} OFFSET ${offset}`);
  return { rows, page, pages };
}
