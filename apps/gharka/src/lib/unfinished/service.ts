import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { EstimateChoices } from "../estimate/schemas";
import { createOrderPeriodsService } from "../delivery-options/service";
import { daySetLabel, resolvePick } from "../order-periods/period";
import { createMealTimeService } from "../meal-times/service";
import { pickLabel } from "../orders/meal-pick";
import { createOrderService } from "../orders/service";
import { pageAt } from "../paging";
import { phoneNeedle } from "../customers/phone";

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
    async save(customerId: string, { plan, portion, meals, ...pick }: EstimateChoices, email?: string): Promise<void> {
      // Signed in now, so the row kept while they waited for their code is this one.
      if (email) await db.run(sql`DELETE FROM checkout_drafts WHERE organization_id = ${org} AND customer_id IS NULL AND email = ${email.toLowerCase()}`);
      const sold = resolvePick(await createOrderPeriodsService(db, org).list(), pick);
      if (!sold) return;
      const at = now();
      await db.run(sql`INSERT INTO checkout_drafts (id, created_at, updated_at, organization_id, customer_id, plan, portion, meals, days, period_id, period_count, weekdays)
        SELECT ${newId("drf")}, ${at}, ${at}, ${org}, ${customerId}, ${plan}, ${portion}, ${meals}, ${sold.days}, ${sold.period.id}, ${sold.count}, ${pick.set}
        WHERE NOT EXISTS (SELECT 1 FROM orders WHERE organization_id = ${org} AND customer_id = ${customerId} AND status = 'pending')
        ON CONFLICT (organization_id, customer_id) DO UPDATE SET plan = excluded.plan, portion = excluded.portion, meals = excluded.meals,
          days = excluded.days, period_id = excluded.period_id, period_count = excluded.period_count, weekdays = excluded.weekdays, updated_at = excluded.updated_at, dismissed_at = NULL`);
    },

    /** A visitor who asked for a sign-in code: kept by email until they sign in, when save() takes over. */
    async saveGuest(email: string, name: string, { plan, portion, meals, ...pick }: EstimateChoices): Promise<void> {
      const sold = resolvePick(await createOrderPeriodsService(db, org).list(), pick);
      if (!sold) return;
      const at = now();
      await db.run(sql`INSERT INTO checkout_drafts (id, created_at, updated_at, organization_id, email, name, plan, portion, meals, days, period_id, period_count, weekdays)
        VALUES (${newId("drf")}, ${at}, ${at}, ${org}, ${email.toLowerCase()}, ${name || null}, ${plan}, ${portion}, ${meals}, ${sold.days}, ${sold.period.id}, ${sold.count}, ${pick.set})
        ON CONFLICT (organization_id, email) DO UPDATE SET name = coalesce(excluded.name, name), plan = excluded.plan, portion = excluded.portion, meals = excluded.meals,
          days = excluded.days, period_id = excluded.period_id, period_count = excluded.period_count, weekdays = excluded.weekdays, updated_at = excluded.updated_at, dismissed_at = NULL`);
    },

    async list(
      { page, q, plan, who }: { page: number; q?: string; plan?: string; who?: "customer" | "visitor" },
      may: readonly string[],
    ): Promise<{ rows: UnfinishedRow[]; total: number; page: number; pages: number; plans: { value: string; label: string }[] }> {
      const at = now();
      const kept = sql`d.organization_id = ${org} AND d.dismissed_at IS NULL AND d.updated_at < ${at - QUIET_MS} AND d.updated_at > ${at - KEPT_MS}`;
      const from = sql`checkout_drafts d LEFT JOIN customers c ON c.id = d.customer_id LEFT JOIN plans p ON p.organization_id = d.organization_id AND p.key = d.plan`;
      const like = q ? `%${phoneNeedle(q.toLowerCase())}%` : null;
      // Contact details are searched only by someone who may see them, or a search would give them away.
      const contact = may.includes("customer:read") ? sql`OR c.phone LIKE ${like} OR d.email LIKE ${like}` : sql``;
      const where = sql`${kept}
        ${like ? sql`AND (lower(coalesce(c.name, d.name, 'Visitor')) LIKE ${like} ${contact})` : sql``}
        ${plan ? sql`AND d.plan = ${plan}` : sql``}
        ${who ? (who === "customer" ? sql`AND d.customer_id IS NOT NULL` : sql`AND d.customer_id IS NULL`) : sql``}`;
      const [[count], plans] = await Promise.all([
        db.all<{ total: number }>(sql`SELECT count(*) AS total FROM ${from} WHERE ${where}`),
        db.all<{ value: string; label: string }>(sql`SELECT DISTINCT d.plan AS value, coalesce(p.name, d.plan) AS label FROM ${from} WHERE ${kept} ORDER BY label`),
      ]);
      const { offset, ...paged } = pageAt(count!.total, page, UNFINISHED_PAGE);
      const found = await db.all<Omit<UnfinishedRow, "picked" | "totalAed" | "period" | "set" | "count"> & { period: string | null; set: string | null; count: number | null; planName: string; sizeName: string | null }>(sql`
        SELECT d.id, d.customer_id AS customerId, coalesce(c.name, d.name, 'Visitor') AS customerName, ${may.includes("customer:read") ? sql`c.phone` : sql`NULL`} AS phone,
          ${may.includes("customer:read") ? sql`d.email` : sql`NULL`} AS email, d.plan, d.portion, d.meals, d.period_id AS period, d.weekdays AS "set", d.period_count AS count, d.updated_at AS updatedAt, coalesce(p.name, d.plan) AS planName, z.name AS sizeName
        FROM ${from}
        LEFT JOIN portion_sizes z ON z.organization_id = d.organization_id AND z.key = d.portion
        WHERE ${where} ORDER BY d.updated_at DESC, d.id LIMIT ${UNFINISHED_PAGE} OFFSET ${offset}`);
      const [prices, times, periods] = await Promise.all([
        createOrderService(db, org, now).prices(found),
        createMealTimeService(db, org).list(),
        createOrderPeriodsService(db, org).list(),
      ]);
      const labels = new Map(times.map((t) => [t.key, t.label]));
      const rows = found.map(({ planName, sizeName, period, set, count, ...d }, i) => {
        const label = periods.find((p) => p.id === period)?.label;
        const bought = label && set && `${label}, ${daySetLabel(set.split(","))}, x${count}`;
        return {
          ...d,
          period: period ?? undefined,
          set: set ?? undefined,
          count: count ?? undefined,
          picked: [planName, sizeName, pickLabel(labels, d.meals), bought].filter(Boolean).join(", "),
          totalAed: prices[i]?.totalAed ?? null,
        };
      });
      return { rows, total: count!.total, plans, ...paged };
    },

    async dismiss(id: string): Promise<boolean> {
      const res = await db.run(sql`UPDATE checkout_drafts SET dismissed_at = ${now()} WHERE id = ${id} AND organization_id = ${org} AND dismissed_at IS NULL`);
      return (res as { meta?: { changes?: number } }).meta?.changes === 1;
    },
  };
}
