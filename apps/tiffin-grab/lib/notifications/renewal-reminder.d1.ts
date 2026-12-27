// D1 sibling of renewal-reminder.ts. Each reminder is one batch (the notice, deduped by its key in relay_outbox), so a rerun of the daily job
// never double-sends. The inquiry bookkeeping around it (open a renewal round, log the reminder, repair links) lives in inquiry-links.service
// and has no D1 port yet, so it comes in as optional `bookkeeping` hooks that can never stop the customer emails.
import { NotFoundError, ValidationError, zonedDateIso } from "@foundry/commons";
import { addDaysIso, daysBetween } from "@foundry/commons/util/dates";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import type { PlanType } from "@/db/schema/enums";
import { templateOf } from "@/lib/catalog/templates";
import { formatDateOnly } from "@/lib/format/datetime";
import { commit } from "@/lib/menu/batch.d1";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { sentKeysWithPrefix } from "@/lib/notifications/dedupe-prefix.d1";
import { orderBrand, orderTemplateVars } from "@/lib/notifications/events";
import { laterOrderD1, lastTiffinD1 } from "@/lib/orders/queries.d1";
import { noVisibleOrgs, type Visible } from "@/lib/tenant/org-scope.d1";

export const RENEWAL_REMINDER_DAYS = [5, 1] as const;
/** Days ahead of a plan's last tiffin that its inquiry's renewal round opens (trials included). */
export const RENEWAL_ROUND_DAYS = 7;

export type RenewalCandidate = {
  orderId: string;
  orderPublicId: string;
  code: string;
  userId: string;
  customerName: string | null;
  mealSize: string | null;
  lastTiffin: string;
  planType: PlanType;
  /** The food category's name and, for a weekly section (Bowls), its style key. */
  categoryName?: string | null;
  mealStyle?: string | null;
  unitLabel?: string | null;
};

export type RenewalEffects = {
  timezone: string;
  now?: number;
  bookkeeping?: {
    openRenewal?(orderId: string): Promise<"opened" | "skipped">;
    logReminderSent?(orderId: string, key: string): Promise<void>;
    reconcile?(sinceMs: number): Promise<{ linked: number; repointed: number }>;
    onError?(err: unknown, what: string): void;
  };
};

export function renewalReminderMessage(c: RenewalCandidate, daysLeft: number) {
  const when = daysLeft === 1 ? "tomorrow" : `on ${formatDateOnly(c.lastTiffin, { mode: "weekdayLong" })}, ${formatDateOnly(c.lastTiffin, { mode: "short" })}`;
  const { unit, ordering } = templateOf({ template: c.planType, name: c.categoryName ?? undefined, mealStyle: c.mealStyle, unitLabel: c.unitLabel });
  const meals = ordering === "quantity";
  return {
    event: meals ? ("order_renewal_reminder_meals" as const) : ("order_renewal_reminder" as const),
    title: `Your plan ends ${when}`,
    // A meal plan has no one-tap renew: the customer picks the dishes again.
    body: meals ? `Renew to keep your ${unit}s coming.` : `Renew in one tap to keep your ${unit}s coming.`,
    // The plan's end moves when a holiday or pause adds days, so a moved end earns a fresh reminder.
    dedupeKey: `renewal:${c.orderPublicId}:${c.lastTiffin}:${daysLeft}`,
    order: orderTemplateVars(c.code, c.customerName, {
      mealSize: c.mealSize ?? unit,
      lastTiffin: formatDateOnly(c.lastTiffin, { mode: "weekday" }),
      lastTiffinWhen: when,
      ...(meals ? { mode: c.planType } : {}),
    }),
  };
}

const note = (m: ReturnType<typeof renewalReminderMessage>, c: Pick<RenewalCandidate, "userId" | "planType" | "mealStyle">, dedupeKey: string) => ({
  event: m.event, recipientId: c.userId, title: m.title, body: m.body, href: c.mealStyle ? `/me/renew?style=${c.mealStyle}` : "/me/renew", data: { order: m.order, ...orderBrand(c.planType) }, dedupeKey,
});

type Row = { orderId: string; orderPublicId: string; code: string; userId: string; customerName: string | null; mealSize: string | null; planType: PlanType; categoryName: string | null; mealStyle: string | null; unitLabel: string | null };

/**
 * Non-trial plans whose last tiffin is exactly `lastTiffin`, for customers with no later plan of any kind: a running or finished renewal means
 * they already renewed, and an unpaid or waitlisted one gets the payment reminder instead. Scoped to `visible` (a job passes "all").
 */
export async function renewalCandidates(db: Db, visible: Visible, lastTiffin: string): Promise<RenewalCandidate[]> {
  if (noVisibleOrgs(visible)) return [];
  const rows = await db.all<Row>(sql`
    select o.id as orderId, o.id as orderPublicId, o.deployment_id as code, o.user_id as userId, u.name as customerName, ms.name as mealSize, p.plan_type as planType, fc.name as categoryName, fc.meal_style as mealStyle, fc.unit_label as unitLabel
    from orders o join users u on u.id = o.user_id join plans p on p.id = o.plan_id left join food_categories fc on fc.key = p.food_category left join meal_sizes ms on ms.id = o.meal_size_id
    where o.status in ('active', 'paused') and o.trial_length is null and o.user_id is not null and u.status = 'active'
      and ${lastTiffinD1("o")} = ${lastTiffin} and not ${laterOrderD1("o")}
      and ${orgSql(visible)}`);
  return rows.map((r) => ({ ...r, lastTiffin }));
}

/** Opens the inquiry renewal round for each plan ending within RENEWAL_ROUND_DAYS. One failing plan never stops the rest. */
export async function openRenewalsDue(db: Db, today: string, fx: Pick<RenewalEffects, "bookkeeping">): Promise<number> {
  const open = fx.bookkeeping?.openRenewal;
  if (!open) return 0;
  const rows = await db.all<{ id: string }>(sql`
    select o.id from orders o where o.status in ('active', 'paused', 'completed') and o.user_id is not null
      and ${lastTiffinD1("o")} between ${today} and ${addDaysIso(today, RENEWAL_ROUND_DAYS)}`);
  let opened = 0;
  for (const r of rows) {
    try {
      if ((await open(r.id)) === "opened") opened++;
    } catch (err) {
      fx.bookkeeping?.onError?.(err, "open renewal round failed");
    }
  }
  return opened;
}

/** Daily job: queue each reminder once per plan ending. Safe to rerun: the dedupe key drops repeats. */
export async function sendRenewalReminders(db: Db, fx: RenewalEffects) {
  const now = fx.now ?? Date.now();
  const today = zonedDateIso(now, fx.timezone);
  const summary: Record<string, number> = {};
  // Inquiry bookkeeping must never stop the customer emails below.
  summary.roundsOpened = await openRenewalsDue(db, today, fx);
  try {
    const repaired = await fx.bookkeeping?.reconcile?.(now - 2 * 86_400_000);
    if (repaired) { summary.inquiriesLinked = repaired.linked; summary.inquiriesRepointed = repaired.repointed; }
  } catch (err) {
    fx.bookkeeping?.onError?.(err, "inquiry reconcile failed");
  }
  for (const daysLeft of RENEWAL_REMINDER_DAYS) {
    const due = await renewalCandidates(db, "all", addDaysIso(today, daysLeft));
    for (const c of due) {
      const m = renewalReminderMessage(c, daysLeft);
      await commit(db, await noticeStatementsD1(db, note(m, c, m.dedupeKey), { now }), () => new Error("unreachable"));
      await fx.bookkeeping?.logReminderSent?.(c.orderId, m.dedupeKey).catch((err) => fx.bookkeeping?.onError?.(err, "reminder activity failed"));
    }
    summary[`days${daysLeft}`] = due.length;
  }
  return summary;
}

/**
 * Staff "Send reminder now" from the Renewals page: the same email, for a running plan with no later plan (trials included, as a conversion
 * nudge), at most once a day per plan. Its key reads `staff-<date>` where the daily job writes days-left. `actor.visible` is required: the
 * order must be in an organization the staff member sees, or it reads as not found.
 */
export async function sendRenewalReminderNow(db: Db, actor: { visible: Visible }, orderId: string, fx: Pick<RenewalEffects, "timezone" | "now">): Promise<"sent" | "already-sent"> {
  const now = fx.now ?? Date.now();
  const today = zonedDateIso(now, fx.timezone);
  const [c] = await db.all<Row & { status: string; lastTiffin: string | null; later: number }>(sql`
    select o.id as orderId, o.id as orderPublicId, o.deployment_id as code, o.user_id as userId, o.status as status, u.name as customerName, ms.name as mealSize,
      p.plan_type as planType, fc.name as categoryName, fc.meal_style as mealStyle, fc.unit_label as unitLabel, ${lastTiffinD1("o")} as lastTiffin, ${laterOrderD1("o")} as later
    from orders o join users u on u.id = o.user_id join plans p on p.id = o.plan_id left join food_categories fc on fc.key = p.food_category left join meal_sizes ms on ms.id = o.meal_size_id
    where o.id = ${orderId} and ${orgSql(actor.visible)} limit 1`);
  if (!c?.userId) throw new NotFoundError("Order not found");
  if (!["active", "paused"].includes(c.status) || c.later || !c.lastTiffin || c.lastTiffin < today) {
    throw new ValidationError("Only a running plan with no next plan booked gets a renewal reminder");
  }
  const dedupeKey = `renewal:${c.orderPublicId}:${c.lastTiffin}:staff-${today}`;
  // The engine suffixes the channel onto the key, so match by prefix.
  if ((await sentKeysWithPrefix(db, dedupeKey)).size > 0) return "already-sent";
  const m = renewalReminderMessage({ ...c, lastTiffin: c.lastTiffin }, daysBetween(today, c.lastTiffin));
  await commit(db, await noticeStatementsD1(db, note(m, c, dedupeKey), { now }), () => new Error("unreachable"));
  return "sent";
}

const orgSql = (visible: Visible) => (visible === "all" ? sql`1 = 1` : noVisibleOrgs(visible) ? sql`1 = 0` : sql`o.organization_id in (select value from json_each(${JSON.stringify(visible)}))`);
