import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { isStaffEmail } from "../auth/membership";
import { normalizePhone } from "../customers/phone";
import { createDeliveryOptionsService } from "../delivery-options/service";
import { createOrderService, type OrderResult } from "../orders/service";
import { codEnabled } from "../payments/cod";
import type { AddressInput } from "../customers/schemas";
import { DURATIONS, toIso, startWindow } from "../plan-builder";
import { createSettingsService } from "../settings/service";
import type { DeliveryInput, PlaceOrderInput } from "./schemas";

export type LinkResult = { ok: true; customerId: string } | { ok: false; code: "unverified" | "conflict" | "staff" };
export type Profile = { name: string; ownName: boolean; phone: string | null; dietary: string | null; address: AddressInput | null };
export type MyPlan = {
  id: string;
  planName: string;
  status: string;
  paymentStatus: string;
  startDate: string;
  lastDate: string | null;
  nextDate: string | null;
  remaining: number;
  totalAed: number;
  vatBps: number;
  coinDiscountAed: number;
};
export type LinkUser = { id: string; email: string; name: string; emailVerified: boolean };

const isUnique = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as { cause?: unknown })?.cause ?? e));

const audit = (org: string, userId: string, action: string, target: string) =>
  sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
    SELECT ${newId("aud")}, ${Date.now()}, ${userId}, ${org}, ${action}, ${userId}, ${target}, '{}'`;

export async function linkedId(db: CrmDb, org: string, userId: string): Promise<string | undefined> {
  const [row] = await db.all<{ id: string }>(sql`SELECT id FROM customers WHERE organization_id = ${org} AND user_id = ${userId}`);
  return row?.id;
}

/** The customer record this account owns: the one already linked, else the unclaimed one with its email, else a new one. */
export async function linkCustomer(db: CrmDb, org: string, user: LinkUser): Promise<LinkResult> {
  if (await isStaffEmail(db, user.email)) return { ok: false, code: "staff" };
  // An unverified address proves nothing about who owns the record that carries it.
  if (!user.emailVerified) return { ok: false, code: "unverified" };
  const had = await linkedId(db, org, user.id);
  if (had) return { ok: true, customerId: had };

  const email = user.email.trim().toLowerCase();
  const now = Date.now();
  const [same] = await db.all<{ id: string; user_id: string | null }>(
    sql`SELECT id, user_id FROM customers WHERE organization_id = ${org} AND lower(email) = ${email}`,
  );
  if (same?.user_id && same.user_id !== user.id) return { ok: false, code: "conflict" };

  const id = same?.id ?? newId("cus");
  try {
    await atomic(db, () => [
      same
        ? sql`UPDATE customers SET user_id = ${user.id}, updated_at = ${now}, updated_by = ${user.id}
            WHERE id = ${id} AND organization_id = ${org} AND user_id IS NULL`
        : sql`INSERT INTO customers (id, created_at, created_by, updated_at, updated_by, organization_id, user_id, name, email, source)
            VALUES (${id}, ${now}, ${user.id}, ${now}, ${user.id}, ${org}, ${user.id}, ${user.name.trim() || email}, ${email}, 'website')`,
      { onlyIfPreviousChanged: 1 as const, query: audit(org, user.id, same ? "customer.link" : "customer.signup", id) },
    ]);
  } catch (e) {
    // Another tab got there first; the unique indexes decide, and the row it wrote is read below.
    if (!isUnique(e)) throw e;
  }
  const linked = await linkedId(db, org, user.id);
  return linked ? { ok: true, customerId: linked } : { ok: false, code: "conflict" };
}

type AddressRow = { label: string; building: string; street: string | null; area: string; emirate: string; instructions: string | null };

const defaultAddress = async (db: CrmDb, org: string, customerId: string) => {
  const [a] = await db.all<AddressRow>(sql`SELECT label, building, street, area, emirate, instructions FROM customer_addresses
    WHERE customer_id = ${customerId} AND organization_id = ${org} AND is_default = 1`);
  return a;
};

export async function profileOf(db: CrmDb, org: string, customerId: string): Promise<Profile> {
  const [[c], a] = await Promise.all([
    db.all<{ name: string; phone: string | null; dietary: string | null; own: number }>(
      sql`SELECT name, phone, dietary, (created_by = user_id) AS own FROM customers WHERE id = ${customerId} AND organization_id = ${org}`,
    ),
    defaultAddress(db, org, customerId),
  ]);
  const address = a
    ? { label: a.label, building: a.building, street: a.street ?? undefined, area: a.area, emirate: a.emirate as AddressInput["emirate"], instructions: a.instructions ?? undefined }
    : null;
  return { name: c!.name, ownName: Boolean(c!.own), phone: c!.phone, dietary: c!.dietary, address };
}

/** Fills what the record lacks and makes this the default address. Never overwrites what staff typed. */
export async function saveDelivery(
  db: CrmDb,
  org: string,
  customerId: string,
  userId: string,
  input: DeliveryInput,
): Promise<{ ok: true } | { ok: false; code: "phone_taken" | "invalid" }> {
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, code: "invalid" };
  const a = input.address;
  const had = await defaultAddress(db, org, customerId);
  const same =
    had && (["label", "building", "street", "area", "emirate", "instructions"] as const).every((k) => (had[k] ?? "") === (a[k] ?? ""));
  const now = Date.now();
  try {
    await atomic(db, () => [
      // A name from the first sign-up may have been typed by someone else, so its owner can correct it.
      sql`UPDATE customers SET name = CASE WHEN created_by = ${userId} THEN ${input.name ?? sql`name`} ELSE name END, phone = coalesce(nullif(phone, ''), ${phone}), dietary = coalesce(nullif(dietary, ''), ${input.dietary || null}),
          updated_at = ${now}, updated_by = ${userId}
        WHERE id = ${customerId} AND organization_id = ${org}`,
      ...(same
        ? []
        : [
            sql`UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ${customerId} AND organization_id = ${org}`,
            sql`INSERT INTO customer_addresses (id, created_at, created_by, updated_at, updated_by, organization_id, customer_id, label, building, street, area, emirate, instructions, is_default)
              VALUES (${newId("cad")}, ${now}, ${userId}, ${now}, ${userId}, ${org}, ${customerId}, ${a.label}, ${a.building}, ${a.street ?? null}, ${a.area}, ${a.emirate}, ${a.instructions ?? null}, 1)`,
          ]),
      audit(org, userId, "customer.delivery", customerId),
    ]);
  } catch (e) {
    if (isUnique(e)) return { ok: false, code: "phone_taken" };
    throw e;
  }
  return { ok: true };
}

// Only these columns leave the server: notes, owner and who sold it are staff data.
export async function myPlans(db: CrmDb, org: string, customerId: string, now: () => number = Date.now): Promise<MyPlan[]> {
  const today = toIso(startWindow(new Date(now()), await createSettingsService(db, org, now).rules()).today);
  const rows = await db.all<Omit<MyPlan, "totalAed" | "coinDiscountAed"> & { total: number; coinDiscount: number }>(sql`SELECT o.id, coalesce(p.name, o.plan_key) AS planName, o.status,
      o.payment_status AS paymentStatus, o.start_date AS startDate, o.total, o.coin_discount AS coinDiscount, o.vat_bps AS vatBps,
      max(d.date) AS lastDate, min(CASE WHEN d.date >= ${today} THEN d.date END) AS nextDate, count(CASE WHEN d.date >= ${today} THEN 1 END) AS remaining
    FROM orders o
    LEFT JOIN plans p ON p.key = o.plan_key AND p.organization_id = o.organization_id
    LEFT JOIN deliveries d ON d.order_id = o.id AND d.status = 'scheduled'
    WHERE o.customer_id = ${customerId} AND o.organization_id = ${org}
    GROUP BY o.id ORDER BY o.start_date DESC`);
  return rows.map(({ total, coinDiscount, ...r }) => ({ ...r, totalAed: total / 100, coinDiscountAed: coinDiscount / 100 }));
}

/** The one-running-plan rule orders.create applies, asked before there is anything to create. */
export async function overlaps(db: CrmDb, org: string, customerId: string, dates: string[]): Promise<boolean> {
  const [clash] = await db.all(sql`SELECT 1 FROM deliveries d JOIN orders o ON o.id = d.order_id
    WHERE o.customer_id = ${customerId} AND o.organization_id = ${org} AND o.status = 'active' AND d.status = 'scheduled'
      AND d.date BETWEEN ${dates[0]} AND ${dates.at(-1)} LIMIT 1`);
  return Boolean(clash);
}

export type MyDelivery = { date: string; status: string; canPause: boolean; canResume: boolean; closed: boolean; makeup: boolean };
export type MyDeliveries = { id: string; planName: string; status: string; deliveries: MyDelivery[] };

const ownedOrder = async (db: CrmDb, org: string, customerId: string, orderId: string) => {
  const [o] = await db.all<{ id: string; planName: string; status: string }>(sql`SELECT o.id, coalesce(p.name, o.plan_key) AS planName, o.status
    FROM orders o LEFT JOIN plans p ON p.key = o.plan_key AND p.organization_id = o.organization_id
    WHERE o.id = ${orderId} AND o.customer_id = ${customerId} AND o.organization_id = ${org}`);
  return o;
};

/**
 * A cash on delivery order from the public stepper. It waits for staff to start it; price, plan and
 * address come from the server, and only a length on sale is taken.
 */
export async function placeOrder(db: CrmDb, org: string, customerId: string, user: LinkUser, input: PlaceOrderInput, now: () => number = Date.now): Promise<OrderResult> {
  const [cod, profile, { durations }] = await Promise.all([codEnabled(db, org), profileOf(db, org, customerId), createDeliveryOptionsService(db, org).list()]);
  const on = durations.filter((d) => d.active).map((d) => d.days);
  if (!cod || !profile.phone || !profile.address || !(on.length ? on : DURATIONS.map((d) => d.days)).includes(input.days)) return { ok: false, code: "invalid" };
  const actor = { userId: user.id, name: user.name, organizationId: org, role: "customer", permissions: [] };
  return createOrderService(db, org, now).create({ customerId, mealSizeId: input.mealSizeId, days: input.days, startDate: input.start, frequencyId: input.freq, meals: input.meals, useCoins: input.useCoins }, actor, { waiting: true });
}

/** One of this customer's own orders with every delivery day; null for anyone else's. Cut-offs and staff ids stay on the server. */
export async function myDeliveries(db: CrmDb, org: string, customerId: string, orderId: string, now: () => number = Date.now): Promise<MyDeliveries | null> {
  const o = await ownedOrder(db, org, customerId, orderId);
  if (!o) return null;
  const rows = await db.all<{ date: string; status: string; cutoff_at: number; makeup_for: string | null; holiday_id: string | null }>(
    sql`SELECT date, status, cutoff_at, makeup_for, holiday_id FROM deliveries WHERE order_id = ${orderId} AND organization_id = ${org} AND status <> 'cancelled' ORDER BY date`,
  );
  const at = now();
  return {
    ...o,
    deliveries: rows.map((d) => {
      const open = o.status === "active" && at < d.cutoff_at;
      return {
        date: d.date,
        status: d.status,
        canPause: open && d.status === "scheduled",
        canResume: open && d.status === "paused" && !d.holiday_id,
        closed: Boolean(d.holiday_id),
        makeup: Boolean(d.makeup_for),
      };
    }),
  };
}

/** Pause or resume one day of the customer's own order, by the rules staff get plus the kitchen's pause limits. */
export async function changeMyDay(
  db: CrmDb,
  org: string,
  customerId: string,
  user: LinkUser,
  input: { orderId: string; date: string; action: "pause" | "resume" },
  now: () => number = Date.now,
): Promise<OrderResult> {
  if (!(await ownedOrder(db, org, customerId, input.orderId))) return { ok: false, code: "not_found" };
  const orders = createOrderService(db, org, now);
  const actor = { userId: user.id, name: user.name, organizationId: org, role: "customer", permissions: [] };
  return input.action === "pause" ? orders.pauseDay(input.orderId, input.date, actor, { limited: true }) : orders.resumeDay(input.orderId, input.date, actor, { limited: true });
}
