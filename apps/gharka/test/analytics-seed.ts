import { env } from "cloudflare:test";
import { orgStmt, TEST_ORG } from "./helpers";
import { applyMigrations } from "./migrate";

export const run = (query: string, ...args: unknown[]) => env.DB.prepare(query).bind(...args).run();
export const at = (dubai: string) => Date.parse(`${dubai}+04:00`);

export async function seedOrg() {
  await applyMigrations();
  await orgStmt().run();
}

let n = 0;
export async function customer(id: string, org = TEST_ORG) {
  n += 1;
  await run("insert into customers (id, created_at, updated_at, organization_id, name, phone) values (?, 1, 1, ?, ?, ?)", id, org, id, `+9715000${String(n).padStart(5, "0")}`);
}

/** An order; money in fils. `over` sets any other column. */
export async function order(id: string, customerId: string, created: number, total: number, over: Record<string, string | number | null> = {}, org = TEST_ORG) {
  const row: Record<string, string | number | null> = { id, created_at: created, updated_at: created, organization_id: org, customer_id: customerId, plan_key: "balanced", tier: "medium", meals: "lunch", days: 1, start_date: "2026-12-01", price_per_day: total, total, vat_bps: 500, payment_status: "paid", ...over };
  const keys = Object.keys(row);
  await run(`insert into orders (${keys.join(",")}) values (${keys.map(() => "?").join(",")})`, ...Object.values(row));
}

export async function payment(id: string, orderId: string, customerId: string, amount: number, paidAt: number, over: { refunded?: number; method?: string; status?: string } = {}, org = TEST_ORG) {
  await run(
    "insert into payments (id, created_at, updated_at, organization_id, order_id, customer_id, method, status, amount, refunded, paid_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, paidAt, paidAt, org, orderId, customerId, over.method ?? "cash", over.status ?? "paid", amount, over.refunded ?? 0, paidAt,
  );
}
