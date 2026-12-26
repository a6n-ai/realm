// Loads the owner's kitchen workbook from Settings, into an empty catalogue or in place of everything built on the old one.
import { atomic, newId } from "@foundry/database";
import { type SQL, sql } from "drizzle-orm";
import { CATALOGUE_TABLES, kitchenSql, type Sheets } from "../../../scripts/lib/kitchen-sql";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";

export const CONFIRM_WORD = "REIMPORT";
const MAX_BYTES = 5_000_000;
// Stripe retries a webhook for up to 3 days.
const WEBHOOK_RETRY_MS = 3 * 24 * 60 * 60 * 1000;

export type ImportPreview = { dishes: number; mealSizes: number; orders: number; paidOrders: number; menuWeeks: number; openLinks: number };
export type ImportResult =
  | { ok: true; counts: Record<string, number> }
  | { ok: false; code: "not_owner" | "not_confirmed" | "has_data" | "has_paid_orders" | "open_payment_link" }
  | { ok: false; code: "bad_workbook"; reason: string };

const bad = (reason: string) => ({ ok: false, code: "bad_workbook", reason }) as const;
const isOwner = (actor: Actor) => actor.role.split(",").some((r) => r.trim() === "owner");

// Money received is never deleted: a refunded payment still counts, and any order status but unpaid does.
const paidPayment = (org: string) => sql`SELECT 1 FROM payments WHERE organization_id = ${org} AND status = 'paid'`;
const moneyTaken = (org: string) => sql`(EXISTS (${paidPayment(org)}) OR EXISTS (SELECT 1 FROM orders WHERE organization_id = ${org} AND payment_status <> 'unpaid'))`;
// The webhook ignores a payment whose row is gone, and it can arrive days late. A cancelled row counts too:
// cancel() cannot expire a session the customer has already completed.
const openLinks = (org: string, now: number) => sql`SELECT count(*) FROM payments
  WHERE organization_id = ${org} AND method = 'stripe' AND (session_id IS NOT NULL OR intent_id IS NOT NULL OR expires_at > ${now}) AND status <> 'paid'
    AND (expires_at IS NULL OR expires_at > ${now - WEBHOOK_RETRY_MS})`;

async function blocker(db: CrmDb, org: string, now: number): Promise<ImportResult | null> {
  const [r] = await db.all<{ paid: number; open: number }>(sql`SELECT ${moneyTaken(org)} AS paid, (${openLinks(org, now)}) AS open`);
  if (r.paid) return { ok: false, code: "has_paid_orders" };
  if (r.open) return { ok: false, code: "open_payment_link" };
  return null;
}

/** What a reimport would remove; null for anyone but an owner. */
export async function importPreview(db: CrmDb, actor: Actor, now = Date.now()): Promise<ImportPreview | null> {
  if (!isOwner(actor)) return null;
  const org = actor.organizationId;
  const [row] = await db.all<ImportPreview>(sql`SELECT
    (SELECT count(*) FROM dishes WHERE organization_id = ${org}) AS dishes,
    (SELECT count(*) FROM meal_sizes WHERE organization_id = ${org}) AS mealSizes,
    (SELECT count(*) FROM orders WHERE organization_id = ${org}) AS orders,
    (SELECT count(*) FROM orders o WHERE o.organization_id = ${org} AND (o.payment_status <> 'unpaid'
      OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.organization_id = ${org} AND p.status = 'paid'))) AS paidOrders,
    (SELECT count(*) FROM menu_weeks WHERE organization_id = ${org}) AS menuWeeks,
    (${openLinks(org, now)}) AS openLinks`);
  return row;
}

/** Everything built on the old catalogue, in an order the foreign keys allow. */
function removeStmts(org: string): SQL[] {
  const all = (table: string) => sql`DELETE FROM ${sql.raw(table)} WHERE organization_id = ${org}`;
  return [
    // Unsent mail about orders that are about to go. A cancellation notice stays true, so it is still sent.
    sql`UPDATE relay_outbox SET status = 'suppressed', last_error = 'order removed by workbook reimport'
      WHERE organization_id = ${org} AND status = 'pending' AND event <> 'order_cancelled'
        AND EXISTS (SELECT 1 FROM orders o WHERE o.organization_id = ${org} AND instr(relay_outbox.idempotency_key, o.id) > 0)`,
    all("meal_selections"),
    // These rows stay and only lose their link; wallet_entries points at payments too.
    sql`UPDATE wallet_entries SET order_id = NULL, payment_id = NULL WHERE organization_id = ${org}`,
    sql`UPDATE inquiries SET order_id = NULL WHERE organization_id = ${org}`,
    sql`UPDATE tickets SET order_id = NULL WHERE organization_id = ${org}`,
    // What an order gave or took goes with it; staff gives and takes stay.
    sql`DELETE FROM coin_entries WHERE organization_id = ${org} AND order_id IS NOT NULL`,
    sql`UPDATE referrals SET order_id = NULL WHERE organization_id = ${org}`,
    // Coupons stay; the uses they counted go with the orders.
    all("coupon_uses"),
    ...["payments", "deliveries", "order_activity", "orders", "menu_weeks"].map(all),
    // The sizes and order periods a targeted rule points at get new ids.
    sql`DELETE FROM discounts WHERE organization_id = ${org} AND (kind = 'meal_size' OR (kind = 'delivery' AND target_id IS NOT NULL))`,
    ...[...CATALOGUE_TABLES, "ingredients"].map(all),
  ];
}

/**
 * Loads the workbook, all of it or none. Without `replace` the catalogue must be empty; with it the old
 * catalogue, orders and menus are deleted in the same batch, so any failure keeps them.
 */
export async function importWorkbook(db: CrmDb, actor: Actor, bytes: Uint8Array, { replace = false } = {}, now = Date.now()): Promise<ImportResult> {
  if (!isOwner(actor)) return { ok: false, code: "not_owner" };
  const org = actor.organizationId;
  if (replace) {
    const why = await blocker(db, org, now);
    if (why) return why;
  } else {
    const [used] = await db.all<{ n: number }>(sql`SELECT (SELECT count(*) FROM dishes WHERE organization_id = ${org})
      + (SELECT count(*) FROM meal_sizes WHERE organization_id = ${org}) + (SELECT count(*) FROM dish_categories WHERE organization_id = ${org}) AS n`);
    if (used.n !== 0) return { ok: false, code: "has_data" };
  }

  let built: ReturnType<typeof kitchenSql>;
  try {
    const XLSX = await import("xlsx");
    const book = XLSX.read(bytes, { type: "array", cellDates: true });
    const sheets: Sheets = Object.fromEntries(book.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true, defval: null })]));
    built = kitchenSql(sheets, org, now);
  } catch (e) {
    return bad(e instanceof Error ? e.message : String(e));
  }
  // Headers with no rows parse cleanly and would replace the kitchen with nothing.
  if (!built.counts.dishes || !built.counts.recipeLines || !built.counts.mealSizes) return bad("The workbook has no dishes, recipe lines or plans.");

  const count = (table: string) => sql`(SELECT count(*) FROM ${sql.raw(table)} WHERE organization_id = ${org})`;
  const removed = replace
    ? sql`json_object('orders', ${count("orders")}, 'payments', ${count("payments")}, 'dishes', ${count("dishes")},
        'mealSizes', ${count("meal_sizes")}, 'menuWeeks', ${count("menu_weeks")})`
    : sql`NULL`;
  try {
    await atomic(db, () => [
      // Checked again inside the batch: a payment may have landed since the check above. json() of a plain word raises.
      ...(replace ? [sql`SELECT CASE WHEN ${moneyTaken(org)} OR (${openLinks(org, now)}) > 0 THEN json('blocked') END`] : []),
      // Before the deletes, so it records what they removed.
      sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
        VALUES (${newId("aud")}, ${now}, ${actor.userId}, ${org}, ${replace ? "catalogue.reimport" : "catalogue.import"}, ${actor.userId}, ${org},
          json_object('imported', json(${JSON.stringify(built.counts)}), 'removed', ${removed}))`,
      ...(replace ? removeStmts(org) : []),
      ...built.statements.map((s) => sql.raw(s)),
      // The menu cycle is as long as the workbook's calendar, its last day with a dish.
      sql`UPDATE kitchen_settings SET data = json_set(data, '$.menuCycleDays', (SELECT max(cycle_day) FROM dishes WHERE organization_id = ${org})) WHERE organization_id = ${org}`,
      // A line naming an unknown dish or ingredient drops out of its join without an error.
      sql`SELECT CASE WHEN ${count("recipe_lines")} <> ${built.counts.recipeLines} THEN json('missing') END`,
    ]);
  } catch (e) {
    for (let x = e as { message?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) {
      const json = /malformed JSON/i.test(x.message ?? "");
      if (!json && !/UNIQUE constraint/i.test(x.message ?? "")) continue;
      if (replace) {
        const why = await blocker(db, org, now);
        if (why) return why;
      }
      if (json) return bad("A recipe line names a dish or ingredient that is not in the workbook.");
      // Without replace, two submits at once both pass the empty check and the second lands here.
      return replace ? bad("The workbook repeats a dish code, ingredient key or meal size.") : { ok: false, code: "has_data" };
    }
    throw e;
  }
  return { ok: true, counts: built.counts };
}

/** The upload as the browser sends it: nothing in it is trusted. */
export async function importFromForm(db: CrmDb, actor: Actor, form: unknown, now = Date.now()): Promise<ImportResult> {
  const file = form instanceof FormData ? form.get("file") : null;
  if (!(form instanceof FormData) || !(file instanceof File) || file.size > MAX_BYTES) return bad("Choose the .xlsx workbook, under 5 MB.");
  const replace = form.get("replace") === "true";
  if (replace && form.get("confirm") !== CONFIRM_WORD) return { ok: false, code: "not_confirmed" };
  return importWorkbook(db, actor, new Uint8Array(await file.arrayBuffer()), { replace }, now);
}
