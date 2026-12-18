// Gives a local D1 the e2e logins, a menu week for the plan start and the e2e customer's running plan. Local state only:
//   pnpm exec tsx --require ./scripts/stub-server-only.cjs --tsconfig tsconfig.d1.json scripts/d1/seed-e2e.mts <persistDir>
// The database must already hold the catalog (a copy of the real one, or a fixture) and the baseline migration.
import { hashPassword } from "@foundry/auth";
import { drizzle } from "drizzle-orm/d1";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";
import { bindDbForTests } from "@/db/d1/client";
import * as schema from "@/db/d1/schema";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { createOrderD1 } from "@/lib/orders/create-order.d1";
import { createOrderDepsD1 } from "@/lib/orders/create-order.wiring.d1";
import { e2ePlanStart } from "@/db/test-dates";
import { testPaymentConfig, type TestPaymentConfig } from "@/db/test-payment-config";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: seed-e2e.mts <persistDir>");
  process.exit(2);
}
if (!/\.wrangler\//.test(dir)) throw new Error("persistDir must be under .wrangler/ (local state only)");

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "info@foodmonks.ca";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "AdminDev123!";
const CUSTOMER_EMAIL = process.env.E2E_CUSTOMER_EMAIL ?? "customer@tiffingrab.ca";
const CUSTOMER_PASSWORD = process.env.E2E_CUSTOMER_PASSWORD ?? "Customer123!";

type D1 = Parameters<typeof drizzle>[0] & { prepare(q: string): { bind(...v: unknown[]): { run(): Promise<unknown>; first<T>(): Promise<T | null> } } };
const proxy = await getPlatformProxy<{ DB: D1 }>({ configPath: fileURLToPath(new URL("../../wrangler.start.jsonc", import.meta.url)), persist: { path: dir } });
const d1 = proxy.env.DB;
const db = drizzle(d1, { schema });
bindDbForTests(db);
const now = Date.now();
const rid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 12)}`;
const first = async <T,>(q: string, ...v: unknown[]) => d1.prepare(q).bind(...v).first<T>();
const run = (q: string, ...v: unknown[]) => d1.prepare(q).bind(...v).run();

async function login(id: string, name: string, email: string, role: string, password: string, phone: string | null) {
  const hash = await hashPassword(password);
  const has = await first<{ id: string }>("select id from users where email = ?", email);
  const uid = has?.id ?? id;
  if (!has) {
    await run(
      "insert into users (id, name, email, phone, role, created_at, updated_at, bauth_created_at, bauth_updated_at, password_set, email_verified) values (?,?,?,?,?,?,?,?,?,1,1)",
      uid, name, email, phone, role, now, now, now, now,
    );
  } else await run("update users set role = ?, status = 'active', password_set = 1, email_verified = 1 where id = ?", role, uid);
  const acct = await first<{ id: string }>("select id from account where user_id = ? and provider_id = 'credential'", uid);
  if (acct) await run("update account set password = ? where id = ?", hash, acct.id);
  else await run("insert into account (id, account_id, provider_id, user_id, password, created_at) values (?,?,'credential',?,?,?)", rid("act"), uid, uid, hash, now);
  return uid;
}

const adminId = await login("usr_seed_admin", "Admin", ADMIN_EMAIL, "admin", ADMIN_PASSWORD, null);
await login("usr_seed_customer", "QA Customer", CUSTOMER_EMAIL, "user", CUSTOMER_PASSWORD, "+16475550001");
await run("update users set referral_code = coalesce(referral_code, 'E2ECARD2') where email = ?", CUSTOMER_EMAIL);
const org = await first<{ id: string }>("select id from organization where parent_organization_id is null limit 1");
if (!org) throw new Error("no brand organization in this database");
if (!(await first("select 1 from member where organization_id = ? and user_id = ?", org.id, adminId))) {
  await run("insert into member (id, organization_id, user_id, role, created_at) values (?,?,?,?,?)", rid("mbr"), org.id, adminId, "owner", now);
}

const setPayments = async (mode: "db" | "e2e") => {
  const row = await first<{ pc: string | null }>("select payment_config as pc from app limit 1");
  const next = testPaymentConfig(mode, row?.pc ? (JSON.parse(row.pc) as TestPaymentConfig) : null);
  await run("update app set payment_config = ?", JSON.stringify(next));
};

const start = e2ePlanStart();
if (!(await first("select 1 from menu_weeks where week_start = ?", start))) {
  const src = await first<{ id: string; food_category: string; organization_id: string | null }>(
    "select id, food_category, organization_id from menu_weeks where status = 'released' and food_category = 'tiffin' order by week_start desc limit 1",
  );
  if (!src) throw new Error("no released tiffin menu week to copy");
  const wid = rid("mnw");
  const cutoff = Date.parse(`${start}T00:00:00Z`) - 86_400_000;
  await run(
    "insert into menu_weeks (id, created_at, updated_at, week_start, food_category, status, order_cutoff, released_at, organization_id) values (?,?,?,?,?, 'released', ?, ?, ?)",
    wid, now, now, start, src.food_category, cutoff, now, src.organization_id,
  );
  await run(
    "insert into menu_items (id, created_at, updated_at, menu_week_id, day_of_week, category_id, dish_id, is_default, position, organization_id) select 'mni_' || lower(hex(randomblob(6))), ?, ?, ?, day_of_week, category_id, dish_id, is_default, position, organization_id from menu_items where menu_week_id = ?",
    now, now, wid, src.id,
  );
  console.log("menu week", start);
}

if (await first("select 1 from orders o join users u on u.id = o.user_id where u.email = ? limit 1", CUSTOMER_EMAIL)) console.log("e2e customer already has a plan");
else {
  await setPayments("db");
  const settings = await getAppSettingsD1(db, now);
  const snap = await loadCatalogSnapshotD1(db, settings, org.id, now);
  const size = snap.mealSizes.find((m) => m.key === "maharaja_veg" && !m.trial && !m.custom) ?? snap.mealSizes.find((m) => !m.trial && !m.custom);
  if (!size) throw new Error("no meal size to order");
  const deps = createOrderDepsD1(db, {
    production: false,
    stripeRuntime: async () => null,
    organizationId: async () => org.id,
    unpaid: { cancelOrder: async () => {}, cancelOpenIntent: async () => "none" as const },
    metaPurchase: () => {},
    log: { error: (...a: unknown[]) => console.error(...a) },
    geocode: async () => null,
  } as never);
  const created = await createOrderD1(db, deps, {
    planKey: size.planKey,
    selections: { mealSizeId: size.publicId, frequencyKey: "5_day", persons: 1, mealSlots: ["lunch"], includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: start },
    contact: { email: CUSTOMER_EMAIL, fullName: "QA Customer", phone: "+16475550001", addressLine: "1 Test St", city: "Toronto", postalCode: "M5V 2T6" },
  } as never, { orgId: org.id } as never);
  console.log("e2e customer plan", created.publicId);
}
if (!(await first("select 1 from addons where key = 'e2e-extra-roti'"))) {
  const plan = (await first<{ id: string }>("select id from plans where key = 'veg'")) ?? (await first<{ id: string }>("select id from plans limit 1"));
  if (!plan) throw new Error("no plan to attach the add-on to");
  // Only an add-on in one of the plan's offered slots is offered on its orders.
  const slot = (await first<{ key: string }>("select dc.key from category_plans cp join dish_categories dc on dc.id = cp.category_id where cp.plan_id = ? and dc.key in ('roti', 'bread') limit 1", plan.id))
    ?? (await first<{ key: string }>("select dc.key from category_plans cp join dish_categories dc on dc.id = cp.category_id where cp.plan_id = ? limit 1", plan.id));
  if (!slot) throw new Error("the plan offers no slot");
  await run(
    "insert into addons (id, created_at, updated_at, key, name, category, plan_id, price_per_tiffin, tu_amount, max_qty, organization_id) values (?,?,?, 'e2e-extra-roti', 'Extra Roti', ?, ?, 150, 100, 5, ?)",
    rid("add"), now, now, slot.key, plan.id, org.id,
  );
}
await setPayments("e2e");
mkdirSync("e2e/.auth", { recursive: true });
writeFileSync("e2e/.auth/seed.json", `${JSON.stringify({ planStart: start })}\n`);
bindDbForTests(null);
await proxy.dispose();
