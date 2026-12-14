import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { EstimateChoices } from "../estimate/schemas";
import { createDeliveryOptionsService } from "../delivery-options/service";
import { createMealTimeService } from "../meal-times/service";
import { pickLabel } from "../orders/meal-pick";
import { createOrderService } from "../orders/service";
import { pageAt } from "../paging";
import { PORTIONS } from "../plan-builder";

export const UNFINISHED_PAGE = 25;
// Someone this recent may still be checking out; anyone older than this has moved on.
const QUIET_MS = 30 * 60_000;
const KEPT_MS = 30 * 24 * 60 * 60_000;

export type UnfinishedRow = EstimateChoices & {
  id: string;
  /** Null for a visitor who never entered their sign-in code. */
  customerId: string | null;
  customerName: string;
  email: string | null;
  phone: string | null;
  picked: string;
  /** Today's price; null when the picks are no longer sold. */
  totalAed: number | null;
  updatedAt: number;
};

export function createDraftService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    /** A customer with an order waiting for staff has not dropped out, so nothing is kept for them. */
    async save(customerId: string, { plan, portion, meals, freq, days }: EstimateChoices, email?: string): Promise<void> {
      const at = now();
      // Signed in now, so the row kept while they waited for their code is this one.
      if (email) await db.run(sql`DELETE FROM checkout_drafts WHERE organization_id = ${org} AND customer_id IS NULL AND email = ${email.toLowerCase()}`);
      await db.run(sql`INSERT INTO checkout_drafts (id, created_at, updated_at, organization_id, customer_id, plan, portion, meals, freq, days)
        SELECT ${newId("drf")}, ${at}, ${at}, ${org}, ${customerId}, ${plan}, ${portion}, ${meals}, ${freq ?? null}, ${days}
        WHERE NOT EXISTS (SELECT 1 FROM orders WHERE organization_id = ${org} AND customer_id = ${customerId} AND status = 'pending')
        ON CONFLICT (organization_id, customer_id) DO UPDATE SET plan = excluded.plan, portion = excluded.portion, meals = excluded.meals,
          freq = excluded.freq, days = excluded.days, updated_at = excluded.updated_at, dismissed_at = NULL`);
    },

    /** A visitor who asked for a sign-in code: kept by email until they sign in, when save() takes over. */
    async saveGuest(email: string, name: string, { plan, portion, meals, freq, days }: EstimateChoices): Promise<void> {
      const at = now();
      await db.run(sql`INSERT INTO checkout_drafts (id, created_at, updated_at, organization_id, email, name, plan, portion, meals, freq, days)
        VALUES (${newId("drf")}, ${at}, ${at}, ${org}, ${email.toLowerCase()}, ${name || null}, ${plan}, ${portion}, ${meals}, ${freq ?? null}, ${days})
        ON CONFLICT (organization_id, email) DO UPDATE SET name = coalesce(excluded.name, name), plan = excluded.plan, portion = excluded.portion, meals = excluded.meals,
          freq = excluded.freq, days = excluded.days, updated_at = excluded.updated_at, dismissed_at = NULL`);
    },

    async list({ page }: { page: number }, may: readonly string[]): Promise<{ rows: UnfinishedRow[]; total: number; page: number; pages: number }> {
      const at = now();
      const where = sql`d.organization_id = ${org} AND d.dismissed_at IS NULL AND d.updated_at < ${at - QUIET_MS} AND d.updated_at > ${at - KEPT_MS}`;
      const [count] = await db.all<{ total: number }>(sql`SELECT count(*) AS total FROM checkout_drafts d WHERE ${where}`);
      const { offset, ...paged } = pageAt(count!.total, page, UNFINISHED_PAGE);
      const found = await db.all<Omit<UnfinishedRow, "picked" | "totalAed" | "freq"> & { freq: string | null; planName: string }>(sql`
        SELECT d.id, d.customer_id AS customerId, coalesce(c.name, d.name, 'Visitor') AS customerName, ${may.includes("customer:read") ? sql`c.phone` : sql`NULL`} AS phone,
          ${may.includes("customer:read") ? sql`d.email` : sql`NULL`} AS email, d.plan, d.portion, d.meals, d.freq, d.days, d.updated_at AS updatedAt, coalesce(p.name, d.plan) AS planName
        FROM checkout_drafts d LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN plans p ON p.organization_id = d.organization_id AND p.key = d.plan
        WHERE ${where} ORDER BY d.updated_at DESC, d.id LIMIT ${UNFINISHED_PAGE} OFFSET ${offset}`);
      const [prices, times, { frequencies }] = await Promise.all([
        createOrderService(db, org, now).prices(found),
        createMealTimeService(db, org).list(),
        createDeliveryOptionsService(db, org).list(),
      ]);
      const labels = new Map(times.map((t) => [t.key, t.label]));
      const rows = found.map(({ planName, freq, ...d }, i) => ({
        ...d,
        freq: freq ?? undefined,
        picked: [planName, PORTIONS.find((p) => p.id === d.portion)?.label, pickLabel(labels, d.meals), `${d.days} days`, frequencies.find((f) => f.id === freq)?.name].filter(Boolean).join(", "),
        totalAed: prices[i]!,
      }));
      return { rows, total: count!.total, ...paged };
    },

    async dismiss(id: string): Promise<boolean> {
      const res = await db.run(sql`UPDATE checkout_drafts SET dismissed_at = ${now()} WHERE id = ${id} AND organization_id = ${org} AND dismissed_at IS NULL`);
      return (res as { meta?: { changes?: number } }).meta?.changes === 1;
    },
  };
}
