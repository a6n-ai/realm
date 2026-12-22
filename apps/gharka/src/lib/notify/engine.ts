import { createEngine, type StorageAdapter } from "@relay/notify";
import { type SQL, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Mailer } from "../mail/mailer";
import { readDetails } from "../organization/service";
import { loadTemplates } from "./template-service";
import type { NotifyEvent, NotifyVars } from "./outbox";
import { EVENT_INFO, eventMail, type Template } from "./templates";

/** The engine writes `?` placeholders; the app's batches take drizzle SQL, so the text is rebuilt with bound values. */
export function toSql(text: string, params: unknown[]): SQL {
  const parts = text.split("?");
  return sql.join(parts.map((p, i) => (i < params.length ? sql`${sql.raw(p)}${params[i]}` : sql.raw(p))), sql.raw(""));
}

export function drizzleAdapter(db: CrmDb): StorageAdapter<SQL> {
  return {
    prepare: toSql,
    all: async <T>(text: string, params: unknown[] = []) => db.all<T>(toSql(text, params)),
    run: async (text, params = []) => {
      const r = (await db.run(toSql(text, params))) as { meta?: { changes?: number } };
      return { changes: r.meta?.changes ?? 0 };
    },
    tableInfo: async (table) => db.all(sql.raw(`PRAGMA table_info(${table})`)),
  };
}

const aed = (fils: unknown) => `AED ${(Number(fils) / 100).toFixed(2)}`;

/** What the bell says. Wording stays short; the email carries the detail. */
export function inboxCopy(event: NotifyEvent | null, v: Record<string, unknown>): { title: string; body: string } {
  const label = event ? EVENT_INFO[event].label : "Notice";
  const plan = v.planName ? String(v.planName) : "";
  switch (event) {
    case "order_created":
      return { title: label, body: `${plan}, ${String(v.days)} days from ${String(v.startDate)}.` };
    case "payment_received":
      return { title: label, body: `${aed(v.amount)}${plan ? ` for ${plan}` : ""}.` };
    case "refund_issued":
    case "wallet_credited":
      return { title: label, body: `${aed(v.amount)}.` };
    default:
      return { title: label, body: plan ? `${plan}.` : "" };
  }
}

const IN_APP: NotifyEvent[] = [
  "order_created", "order_cancelled", "payment_received", "refund_issued", "wallet_credited", "holiday_declared", "holiday_removed",
  "ticket_created", "ticket_reply", "ticket_resolved", "payment_reminder", "renewal_reminder", "order_completed", "announcement",
];
const events = Object.fromEntries(
  (Object.keys(EVENT_INFO) as NotifyEvent[]).map((e) => [e, { channels: IN_APP.includes(e) ? (["in_app", "email"] as const) : (["email"] as const) }]),
) as unknown as Record<NotifyEvent, { channels: ("in_app" | "email")[] }>;

/** The bell is always on; email is on when a mailer is given. `now` is for tests. */
export function notifyEngine(db: CrmDb, opts: { mailer?: Mailer; now?: () => number } = {}) {
  const kitchens = new Map<string, Promise<{ details: Awaited<ReturnType<typeof readDetails>>; own: Map<string, Template> }>>();
  const kitchen = (org: string) => {
    let k = kitchens.get(org);
    if (!k) kitchens.set(org, (k = Promise.all([readDetails(db, org), loadTemplates(db, org)]).then(([details, own]) => ({ details, own }))));
    return k;
  };
  const { mailer } = opts;
  return createEngine<NotifyEvent, SQL>({
    storage: drizzleAdapter(db),
    events,
    now: opts.now,
    channels: {
      in_app: { render: ({ event, vars }) => inboxCopy(event, vars) },
      ...(mailer
        ? {
            email: {
              tenantColumn: "organization_id",
              recipients: { table: "customers", idColumn: "id", emailColumn: "email", tenantColumn: "organization_id" },
              render: async (row) => {
                const k = await kitchen(row.tenant);
                const [c] = await db.all<{ name: string }>(sql`SELECT name FROM customers WHERE id = ${row.recipientId}`);
                return eventMail(row.event, row.payload as NotifyVars, { name: c?.name ?? "there", kitchen: k.details }, k.own.get(row.event));
              },
              transport: {
                send: async (mail) => {
                  const r = await mailer.sendEvent(mail);
                  return { status: r.status === "failed" ? "failed" : r.status === "suppressed" ? "suppressed" : "sent", messageId: r.messageId };
                },
              },
            },
          }
        : {}),
    },
  });
}
