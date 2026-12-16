import { env, SELF } from "cloudflare:test";
import { expect } from "vitest";
import { sheets } from "../scripts/lib/kitchen-fixture";
import { CATALOGUE_TABLES, kitchenSql } from "../scripts/lib/kitchen-sql";
import { memoryMailer } from "../src/lib/mail/memory-mailer";
import type { Actor } from "../src/lib/auth/actor";
import { builtInPermissions, type OrgRole } from "../src/lib/auth/permissions";

export const BASE = "http://app.localhost/api/auth";
export const json = { "content-type": "application/json" };
export const headersFor = (cookie: string) => new Headers({ cookie });

let seq = 0;
export const freshId = () => `${Date.now().toString(36)}${(seq += 1)}`;

// Each call gets its own client IP so the per-IP OTP limit never trips across tests.
export function freshIp(): Record<string, string> {
  seq += 1;
  return { "cf-connecting-ip": `10.1.${Math.floor(seq / 250)}.${(seq % 250) + 1}` };
}

// Every test user lives in one shared organisation unless a test builds its own.
export const TEST_ORG = "org_test";
export async function ensureTestOrg(): Promise<string> {
  await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values (?, 'Test org', 'test-org', ?)")
    .bind(TEST_ORG, Date.now())
    .run();
  return TEST_ORG;
}

export async function insertUser(email: string, role: OrgRole, status: "active" | "removed" = "active"): Promise<string> {
  const id = `usr_${freshId()}`;
  const now = Date.now();
  await env.DB.prepare(
    "insert into users (id, name, email, status, password_set, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, email, email, status, status === "active" ? 1 : 0, now, now)
    .run();
  if (status === "active") await addMember(id, await ensureTestOrg(), role, now);
  return id;
}

/** An Actor as requireActor builds it, for unit tests of cores and services. */
export function actorOf(userId: string, name: string, role: OrgRole, organizationId = TEST_ORG): Actor {
  return { userId, name, organizationId, role, permissions: builtInPermissions(role) };
}

export async function sendCode(email: string): Promise<string> {
  const sent = await SELF.fetch(`${BASE}/email-otp/send-verification-otp`, {
    method: "POST",
    headers: { ...json, ...freshIp() },
    body: JSON.stringify({ email, type: "sign-in" }),
  });
  expect(sent.status).toBe(200);
  // The mail goes out after the response.
  await expect.poll(() => memoryMailer.lastCode(email)).toMatch(/^\d{6}$/);
  return memoryMailer.lastCode(email) as string;
}

export async function signInResponse(email: string): Promise<Response> {
  const otp = await sendCode(email);
  return SELF.fetch(`${BASE}/sign-in/email-otp`, {
    method: "POST",
    headers: { ...json, ...freshIp() },
    body: JSON.stringify({ email, otp }),
  });
}

export async function signIn(email: string): Promise<string> {
  const res = await signInResponse(email);
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

export async function insertOrg(slug = `org-${freshId()}`): Promise<string> {
  const id = `org_${freshId()}`;
  await env.DB.prepare("insert into organizations (id, name, slug, created_at) values (?, ?, ?, ?)").bind(id, slug, slug, Date.now()).run();
  return id;
}

export async function addMember(userId: string, organizationId: string, role = "member", at = Date.now()): Promise<string> {
  const id = `mem_${freshId()}`;
  await env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values (?, ?, ?, ?, ?)")
    .bind(id, organizationId, userId, role, at)
    .run();
  return id;
}

/** Batchable statements: the shared test organisation and a membership in it (for tests that seed rows with SQL). */
export const orgStmt = () =>
  env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values (?, 'Test org', 'test-org', ?)").bind(TEST_ORG, Date.now());
export const memberStmt = (userId: string, role = "member") =>
  env.DB.prepare("insert or ignore into members (id, organization_id, user_id, role, created_at) values (?, ?, ?, ?, ?)")
    .bind(`mem_${userId}`, TEST_ORG, userId, role, Date.now());

/** A signed-up customer: a user with no membership. */
export async function insertCustomer(email: string): Promise<string> {
  const id = `usr_${freshId()}`;
  const now = Date.now();
  await env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values (?, ?, ?, 'active', ?, ?)")
    .bind(id, email, email, now, now)
    .run();
  return id;
}

export const userRow = (userId: string) =>
  env.DB.prepare("select * from users where id = ?").bind(userId).first<{ status: string; password_set: number }>();
export const userIdByEmail = async (email: string) =>
  (await env.DB.prepare("select id from users where email = ?").bind(email).first<{ id: string }>())?.id;
export const memberRows = async (userId: string) => (await env.DB.prepare("select * from members where user_id = ?").bind(userId).all()).results;
export const sessionRows = async (userId: string) => (await env.DB.prepare("select * from sessions where user_id = ?").bind(userId).all()).results;

/** Every meal time `mealSizeStmts` seeds: the full day's pick. */
export const ALL_MEALS = ["breakfast", "mid_morning", "lunch", "evening_snack", "dinner"];

export const MON_SAT_KEY = "mon,tue,wed,thu,fri,sat";
const MON_SAT = ["mon", "tue", "wed", "thu", "fri", "sat"] as const;
/** `count` delivery days, Monday to Saturday, on the period `dayPeriodStmt` seeds: as an order and as a priced pick. */
export const days = (count: number) => ({ periodId: "dur_day", weekdays: [...MON_SAT], count });
export const dayPick = (count: number) => ({ period: "dur_day", set: MON_SAT_KEY, count });
export const dayPeriodStmt = () =>
  env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count, sort_order)
    values ('dur_day', 0, 0, ?, 'By the day', 1, 'days', ?, 312, 9)`).bind(TEST_ORG, JSON.stringify([MON_SAT]));

/**
 * Empties orders and the meal sizes and plans they are sold from (children first, for the foreign keys), then
 * seeds the plan "balanced" with an active full-day and a switched-off meal size, both Medium.
 */
export function mealSizeStmts(at: number): D1PreparedStatement[] {
  const clear = ["ticket_messages", "tickets", "inquiry_activity", "inquiries", "wallet_entries", "payments", "meal_selections", "deliveries", "order_activity", "orders", "meal_size_items", "meal_sizes", "meal_times", "plan_sizes", "portion_sizes", "menu_items", "recipe_lines", "dish_plans", "dishes", "plans"];
  const size = (id: string, meals: string, name: string, fils: number, active: number) =>
    env.DB.prepare(`insert into meal_sizes (id, created_at, updated_at, organization_id, key, name, plan_id, tier, base_price, composition_key, active)
      values (?, ?, ?, ?, ?, ?, 'pln_b', 'medium', ?, ?, ?)`).bind(id, at, at, TEST_ORG, `balanced-medium-${id}`, name, fils, meals, active);
  // [key, label, GU x100, main]
  const times = [["breakfast", "Breakfast", 200, 0], ["mid_morning", "Mid-morning", 100, 0], ["lunch", "Lunch", 200, 1], ["evening_snack", "Evening snack", 100, 0], ["dinner", "Dinner", 200, 1]] as const;
  const items = (sizeId: string, keys: string[]) =>
    times.filter(([key]) => keys.includes(key)).map(([key, label, tu], i) =>
      env.DB.prepare(`insert into meal_size_items (id, created_at, updated_at, organization_id, meal_size_id, name, label, category, plan_id, tu_amount, sort_order, meal_time_id)
        values (?, ?, ?, ?, ?, ?, ?, ?, 'pln_b', ?, ?, ?)`).bind(`msi_${sizeId}_${key}`, at, at, TEST_ORG, sizeId, label, label, key, tu, i, `mtm_${key}`));
  return [
    ...clear.map((t) => env.DB.prepare(`delete from ${t}`)),
    orgStmt(),
    dayPeriodStmt(),
    env.DB.prepare(`insert into plans (id, created_at, updated_at, organization_id, key, name)
      values ('pln_b', ?, ?, ?, 'balanced', 'Balanced')`).bind(at, at, TEST_ORG),
    ...([["small", "Small", 85], ["medium", "Medium", 100], ["large", "Large", 115]] as const).flatMap(([key, name, scale], i) => [
      env.DB.prepare("insert into portion_sizes (id, created_at, updated_at, organization_id, key, name, scale, sort_order) values (?, 0, 0, ?, ?, ?, ?, ?) on conflict do nothing").bind(`psz_${key}`, TEST_ORG, key, name, scale, i),
      env.DB.prepare("insert into plan_sizes (id, created_at, updated_at, organization_id, plan_id, size_key) values (?, 0, 0, ?, 'pln_b', ?) on conflict do nothing").bind(`pls_${key}`, TEST_ORG, key),
    ]),
    size("msz_full", "full", "Balanced Medium, Full day", 9000, 1),
    size("msz_off", "bld", "Balanced Medium, Breakfast, lunch and dinner", 7200, 0),
    ...times.map(([key, label, , main], i) =>
      env.DB.prepare(`insert into meal_times (id, created_at, updated_at, organization_id, key, label, sort_order, main) values (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(`mtm_${key}`, at, at, TEST_ORG, key, label, i, main)),
    // A meal is only on sale while its plan has a dish for it.
    ...times.flatMap(([key], i) => [
      env.DB.prepare("insert into dishes (id, created_at, updated_at, organization_id, code, cycle_day, slot, option, name, veg, category) values (?, 0, 0, ?, ?, 99, ?, 'V1', ?, 1, ?)").bind(`dsh_sale_${key}`, TEST_ORG, `SALE-${key}`, `s${i}`, `On sale ${key}`, key),
      env.DB.prepare("insert into dish_plans (id, created_at, updated_at, organization_id, dish_id, plan_id) values (?, 0, 0, ?, ?, 'pln_b')").bind(`dpl_sale_${key}`, TEST_ORG, `dsh_sale_${key}`),
    ]),
    ...items("msz_full", times.map(([key]) => key)),
    ...items("msz_off", ["breakfast", "lunch", "dinner"]),
  ];
}

/** Runs the importer's SQL for the two-dish workbook slice into one kitchen. */
export async function importCatalogue(organizationId: string, at = Date.now()): Promise<void> {
  const { statements } = kitchenSql(sheets, organizationId, at);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
}

/** A meal is only on sale while its plan has a dish for it, and the workbook slice has two dishes. One vegetarian dish with no recipe for every category, on every plan. */
export async function stockDishes(organizationId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`insert into dishes (id, created_at, updated_at, organization_id, code, cycle_day, slot, option, name, veg, category)
      select 'dsh_stock_' || category, 0, 0, organization_id, 'STOCK-' || category, 99, 'z' || row_number() over (order by category), 'Z9', 'Stock ' || category, 1, category
      from (select distinct organization_id, category from meal_size_items where organization_id = ?)`).bind(organizationId),
    env.DB.prepare(`insert into dish_plans (id, created_at, updated_at, organization_id, dish_id, plan_id)
      select 'dpl_stock_' || d.category || '_' || p.id, 0, 0, p.organization_id, d.id, p.id from dishes d JOIN plans p ON p.organization_id = d.organization_id
      where d.organization_id = ? and d.code like 'STOCK-%'`).bind(organizationId),
  ]);
}

/** Empties what importCatalogue wrote, and the audit log, children first. */
export const clearCatalogueStmts = (): D1PreparedStatement[] =>
  ["audit_log", ...CATALOGUE_TABLES, "duration_packages", "plans", "ingredients", "kitchen_settings"].map((t) => env.DB.prepare(`delete from ${t}`));
