import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AnyCol, TableDef } from "@foundry/database/factory";
import { openD1 } from "../spike/harness";
import { tableDefs } from "../schema/index";
import { credentialAccountIds, insertStatements, buildPlan, compareTotals, convertValue, rewriteJsonIds, d1Totals, decimalToInt, exportAll, sourceTotals, type PgColumn, type Source } from "./core";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const PG_TYPE: Record<string, string> = { id: "bigint", ref: "bigint", string: "character varying", text: "text", int: "integer", bool: "boolean", time: "bigint", timestamp: "timestamp with time zone", json: "jsonb", decimal: "numeric", real: "double precision" };

type FakeTable = { def: TableDef; columns: PgColumn[]; rows: Record<string, unknown>[] };

/** A fake Postgres: Snowflake-sized internal ids, public ids, numeric strings, jsonb values. */
function fakePg(defs: TableDef[]): { source: Source; tables: Map<string, FakeTable> } {
  const tables = new Map<string, FakeTable>();
  for (const def of defs) {
    const columns: PgColumn[] = [{ name: "id", type: "bigint" }, { name: "public_id", type: "text" }];
    for (const col of Object.values(def.columns) as AnyCol[]) {
      if (col.spec.kind === "id" || col.spec.kind === "alias") continue;
      columns.push({ name: col.spec.name, type: PG_TYPE[col.spec.kind] ?? "text" });
    }
    tables.set(def.name, { def, columns, rows: [] });
  }
  const source: Source = {
    columns: async (t) => tables.get(t)?.columns ?? null,
    ids: async (t) => tables.get(t)!.rows.map((r) => ({ id: String(r.id), publicId: (r.public_id as string) ?? null })),
    rows: (t) => (async function* () { yield tables.get(t)!.rows; })(),
    aggregates: async (t, sumCols) => {
      const rows = tables.get(t)!.rows;
      const cents = (c: string) => rows.reduce((n, r) => n + decimalToInt(String(r[c] ?? "0"), 2), 0);
      return { count: rows.length, sums: Object.fromEntries(sumCols.map((c) => [c, (cents(c) / 100).toFixed(2)])) };
    },
  };
  return { source, tables };
}

const BASE_ID = 516114353720987000n;
let seq = 0n;
const internalId = () => String(BASE_ID + (seq += 1n));
let tagN = 0;
const tag = () => `${Date.now().toString(36)}${(tagN += 1)}`;

/** Fills every not null column with a value of its kind unless `given` has it. */
function row(t: FakeTable, given: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { id: internalId(), public_id: `${t.def.name.slice(0, 3)}_${tag()}` };
  for (const col of Object.values(t.def.columns) as AnyCol[]) {
    const s = col.spec;
    if (s.kind === "id" || s.kind === "alias" || s.name in given) continue;
    if (!s.notNull || s.hasDefault) continue;
    out[s.name] = { string: `v${tag()}`, text: "text", int: 1, bool: false, time: 1_700_000_000_000, timestamp: new Date(1_700_000_000_000), json: {}, decimal: "1.00", real: 1.5 }[s.kind as string];
  }
  Object.assign(out, given);
  t.rows.push(out);
  return out;
}

const SUBSET = ["organization", "users", "plans", "mealSizes", "deliveryFrequencies", "orders", "payments"] as const;

describe("postgres to D1 import", () => {
  it("maps ids, references, decimals and times, and the totals match", async () => {
    const defs = SUBSET.map((k) => (tableDefs as Record<string, TableDef>)[k]!);
    const { source, tables } = fakePg(defs);
    const T = (n: string) => tables.get(n)!;

    const org = row(T("organization"), { name: "Org", client_code: `c${tag()}` });
    const user = row(T("users"), { email: `u${tag()}@example.com` });
    const plan = row(T("plans"), { key: `p${tag()}`, name: "Plan" });
    const size = row(T("meal_sizes"), { key: `s${tag()}`, name: "Size", plan_id: plan.id, base_price: "10.50", tier: "medium", kcal_min: 1, kcal_max: 2 });
    const freq = row(T("delivery_frequencies"), { key: `f${tag()}`, name: "Freq", days_per_week: 5 });
    const order = row(T("orders"), {
      user_id: user.id, organization_id: org.id, plan_id: plan.id, meal_size_id: size.id, frequency_id: freq.id, created_by: user.id,
      total: "123.45", per_tiffin_price: "6.17", created_at: 1_765_000_000_000, pricing_snapshot: { total: 123.45, lineItems: [] },
    });
    row(T("payments"), { order_id: order.id, amount: "100.10", method: "stripe", status: "paid" });
    row(T("payments"), { order_id: order.id, amount: "23.35", method: "stripe", status: "paid" });

    const statements: string[] = [];
    const { plan: etlPlan, report, manifest } = await exportAll(source, Object.fromEntries(SUBSET.map((k) => [k, (tableDefs as Record<string, TableDef>)[k]!])), async (_t, s) => { statements.push(...s); });
    expect(report.problems).toEqual([]);
    expect(report.orphans).toEqual({});
    expect(manifest.orders).toEqual({ rows: 1, sums: { total: 12345, per_tiffin_price: 617, delivery_charge: 0 } });

    const failed: string[] = [];
    for (const st of statements) {
      try { await h.d1.prepare(st).run(); } catch (e) { failed.push(`${st.slice(0, 1500)} :: ${(e as Error).message.slice(0, 80)}`); }
    }
    expect(failed).toEqual([]);

    const [o] = await h.d1.prepare("SELECT id, user_id, plan_id, total, created_at, pricing_snapshot FROM orders").all<Record<string, unknown>>().then((r: { results: Record<string, unknown>[] }) => r.results);
    expect(o!.id).toBe(order.public_id);
    expect(o!.user_id).toBe(user.public_id);
    expect(o!.plan_id).toBe(plan.public_id);
    expect(o!.total).toBe(12345);
    expect(o!.created_at).toBe(1_765_000_000_000);
    expect(JSON.parse(o!.pricing_snapshot as string)).toEqual({ total: 123.45, lineItems: [] });

    const q = (sql: string) => h.d1.prepare(sql).all<Record<string, number>>().then((r: { results: Record<string, unknown>[] }) => r.results);
    const diffs = compareTotals(await sourceTotals(source, etlPlan), await d1Totals(q, etlPlan));
    expect(diffs).toEqual([]);
  });

  it("plans every table with a target for every reference", async () => {
    const all = Object.values(tableDefs as Record<string, TableDef>);
    const { source } = fakePg(all);
    const plan = await buildPlan(source, tableDefs as Record<string, TableDef>);
    expect(plan.problems).toEqual([]);
    expect(plan.missingTables).toEqual([]);
    expect(plan.tables).toHaveLength(all.length - 2);
    expect(plan.tables.map((t) => t.name)).not.toContain("payment_effects");
    expect(plan.tables.map((t) => t.name)).not.toContain("phone_verification");
  });

  it("splits a row over the statement limit and loads it back whole", async () => {
    await h.d1.exec("CREATE TABLE big_text (id TEXT PRIMARY KEY, name TEXT, html TEXT)");
    const html = `<p>${"é😀x'".repeat(60_000)}</p>`;
    const statements = insertStatements("big_text", ["id", "name", "html"], [["a", "small", "tiny"], ["b", "big", html]]);
    expect(statements.every((s) => s.length < 61_000)).toBe(true);
    for (const st of statements) await h.d1.prepare(st).run();
    const rows = await h.d1.prepare("SELECT id, html FROM big_text ORDER BY id").all<{ id: string; html: string }>().then((r: { results: { id: string; html: string }[] }) => r.results);
    expect(rows).toEqual([{ id: "a", html: "tiny" }, { id: "b", html }]);
  });

  it("points a password account at the new user id and leaves other providers alone", () => {
    const cols = ["id", "account_id", "user_id", "provider_id"];
    const rows = [["acc_1", "436131", "usr_a", "credential"], ["acc_2", "google-sub-77", "usr_a", "google"]];
    credentialAccountIds(cols, rows);
    expect(rows.map((r) => r[1])).toEqual(["usr_a", "google-sub-77"]);
    expect(() => credentialAccountIds(["id"], [])).toThrow();
  });

  it("rewrites internal ids inside JSON and leaves everything else", () => {
    const ids = new Map([["plans", new Map([["436130181959122957", "pln_abc"]])], ["users", new Map([["460488966227886123", "usr_x"]])]]);
    let hits = 0;
    const out = rewriteJsonIds(JSON.stringify({ planId: "436130181959122957", awardedUserIds: ["460488966227886123", "999999999999999999"], at: 1792442753024, note: "436130181959122957 stays in prose" }), ids, () => (hits += 1));
    expect(JSON.parse(out)).toEqual({ planId: "pln_abc", awardedUserIds: ["usr_x", "999999999999999999"], at: 1792442753024, note: "436130181959122957 stays in prose" });
    expect(hits).toBe(2);
  });

  it("refuses a Date in a text column and keeps date text as is", async () => {
    const defs = tableDefs as Record<string, TableDef>;
    const plan = await buildPlan(fakePg(Object.values(defs)).source, defs);
    const cp = plan.tables.find((t) => t.name === "deliveries")!.cols.find((c) => c.col.spec.name === "delivery_date")!;
    const report = { rows: {}, orphans: {}, problems: [] as string[] };
    convertValue(cp, new Date("2026-09-29T00:00:00Z"), "date", new Map(), report, "deliveries.delivery_date");
    expect(report.problems).toEqual([expect.stringContaining("a Date reached")]);
    expect(convertValue(cp, "2026-09-29", "text", new Map(), { rows: {}, orphans: {}, problems: [] }, "x")).toBe("2026-09-29");
  });
});
