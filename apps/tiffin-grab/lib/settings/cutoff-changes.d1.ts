import { NotFoundError, ValidationError, cutoffMsFor } from "@foundry/commons";
import { addDaysIso, isRealDate } from "@foundry/commons/util/dates";
import { makePublicId } from "@foundry/database";
import { and, asc, between, eq, exists, gt, gte, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { ConflictError } from "@/lib/errors";
import { siteForPlanType } from "@/lib/brand";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { rebaseOpenCutoffStatements } from "@/lib/deliveries/cutoff-rebase.d1";
import { humanDate } from "@/lib/deliveries/view";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import { chunks, commit, guard, type Stmt } from "@/lib/menu/batch.d1";
import { noticeStatementsD1 } from "@/lib/notifications/enqueue.d1";
import { orderBrand } from "@/lib/notifications/events";
import { ONGOING, RUNNING } from "@/lib/orders/status";
import { withLease } from "@/lib/orders/order-lock.d1";
import { cutoffMessage } from "@/lib/settings/cutoff-notice";
import { getAppSettingsD1 } from "./settings.d1";
import { cutoffAtFor, cutoffHourOn, cutoffSettingsFor, type CutoffRules } from "./cutoff-hour";

export type CutoffChangeInput = { fromDate: string; untilDate?: string | null; hour: number; notify?: boolean };
export type CutoffChangeView = { publicId: string; fromDate: string; untilDate: string | null; hour: number };
type Range = { fromDate: string; untilDate: string | null };

/** Cutoff rules and weekly category cutoffs share this lease: both re-stamp the same delivery rows. */
export const CUTOFF_LEASE = "cutoff-settings";

/**
 * Seams the D1 code leaves to the caller. `evict` drops the app-settings cache after a write. The cutoff_changed email template
 * (`ensureCutoffTemplates` on PG) is not ensured here: Relay owns templates on D1.
 */
export type CutoffEffects = { evict?: () => Promise<void>; now?: number };

const newChangeId = makePublicId("cut");
const lost = () => new ConflictError("Cutoff settings changed while saving. Try again.");
const ANNOUNCE_CHUNK = 50;

/** Changes that still govern a delivery to come. Today's delivery closed yesterday, so one ending today is over. */
export async function listCutoffChanges(db: Db, fx: CutoffEffects = {}): Promise<CutoffChangeView[]> {
  const today = appTodayIso((await getAppSettingsD1(db, fx.now)).timezone, fx.now);
  return db.select({ publicId: s.cutoffChanges.id, fromDate: s.cutoffChanges.fromDate, untilDate: s.cutoffChanges.untilDate, hour: s.cutoffChanges.hour })
    .from(s.cutoffChanges)
    .where(and(isNull(s.cutoffChanges.cancelledAt), or(isNull(s.cutoffChanges.untilDate), gt(s.cutoffChanges.untilDate, today))))
    .orderBy(asc(s.cutoffChanges.fromDate), asc(s.cutoffChanges.createdAt), sql`rowid`);
}

export async function cutoffChangesPageData(db: Db, fx: CutoffEffects = {}): Promise<{ changes: CutoffChangeView[]; today: string }> {
  const [changes, { timezone }] = await Promise.all([listCutoffChanges(db, fx), getAppSettingsD1(db, fx.now)]);
  return { changes, today: appTodayIso(timezone, fx.now) };
}

/**
 * One atomic batch: the change row and the re-stamp of the open deliveries it covers (under the cutoff lease, lease fence first).
 * The notices go out afterwards in chunks: a big list cannot ride one batch, so the change never waits on the mail. If the send
 * throws, the change is live and the caller runs `announceCutoffChange` again (deduped per customer).
 */
export async function createCutoffChange(db: Db, input: CutoffChangeInput, actorId: string | null, fx: CutoffEffects = {}): Promise<{ publicId: string }> {
  const { fromDate, hour } = input;
  const untilDate = input.untilDate || null;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new ValidationError("Cutoff hour must be an integer 0–23");
  if (!isRealDate(fromDate) || (untilDate && !isRealDate(untilDate))) throw new ValidationError("Pick a valid date");
  if (untilDate && untilDate < fromDate) throw new ValidationError("The last date is before the first date");

  const { publicId, rules } = await withLease(CUTOFF_LEASE, async (still, fence) => {
    const now = fx.now ?? Date.now();
    const current = await getAppSettingsD1(db, now);
    if (fromDate < appTodayIso(current.timezone, now)) throw new ValidationError("The first date cannot be in the past");
    const closed = (date: string) =>
      isCutoffPassed(cutoffAtFor(date, cutoffSettingsFor(current, null)), now) || isCutoffPassed(cutoffMsFor(date, hour, current.timezone), now);
    if (closed(fromDate)) {
      let open = fromDate;
      while (closed(open)) open = addDaysIso(open, 1);
      throw new ValidationError(`Deliveries on ${humanDate(fromDate)} are already past a cutoff. Start from ${humanDate(open)}.`);
    }

    const id = newChangeId();
    const after: CutoffRules = { ...current, cutoffChanges: [...current.cutoffChanges, { fromDate, untilDate, hour, createdAt: now }] };
    const rebase = await rebaseOpenCutoffStatements(db, after, { range: { fromDate, untilDate }, now });
    if (!(await still())) throw lost();
    await commit(db, [
      fence,
      db.insert(s.cutoffChanges).values({ id, fromDate, untilDate, hour, createdBy: actorId, updatedBy: actorId, createdAt: now, updatedAt: now } as never),
      ...rebase,
    ], lost);
    return { publicId: id, rules: after };
  });
  await fx.evict?.();

  if (input.notify !== false) {
    await announceCutoffChange(db, { fromDate, untilDate }, rules, `cutoff:${publicId}`, {
      newTime: cutoffTime(hour),
      fromDate: humanDate(fromDate),
      untilDate: untilDate ? humanDate(untilDate) : "",
      outcome: cutoffMessage({ hour, fromDate, untilDate }),
    }, fx);
  }
  return { publicId };
}

export async function cancelCutoffChange(db: Db, publicId: string, actorId: string | null, notify = true, fx: CutoffEffects = {}): Promise<void> {
  const out = await withLease(CUTOFF_LEASE, async (still, fence) => {
    const now = fx.now ?? Date.now();
    const [row] = await db.select().from(s.cutoffChanges)
      .where(and(eq(s.cutoffChanges.id, publicId), isNull(s.cutoffChanges.cancelledAt))).limit(1);
    if (!row) throw new NotFoundError("Cutoff change not found");
    const before = await getAppSettingsD1(db, now);
    const today = appTodayIso(before.timezone, now);
    if (row.untilDate && row.untilDate <= today) throw new ValidationError("This change has already ended");
    const after: CutoffRules = { ...before, cutoffChanges: before.cutoffChanges.filter((c) => c.createdAt !== row.createdAt || c.fromDate !== row.fromDate || c.hour !== row.hour) };

    // Same rule as a new change: only tomorrow's cutoff can be past under one hour and ahead under the other.
    const tomorrow = addDaysIso(today, 1);
    const [was, will] = [cutoffAtFor(tomorrow, cutoffSettingsFor(before, null)), cutoffAtFor(tomorrow, cutoffSettingsFor(after, null))];
    if (was !== will && (isCutoffPassed(was, now) || isCutoffPassed(will, now))) {
      throw new ValidationError("Tomorrow's deliveries are past a cutoff. Cancel this change after midnight.");
    }

    const range = { fromDate: row.fromDate, untilDate: row.untilDate };
    const rebase = await rebaseOpenCutoffStatements(db, after, { range, now });
    if (!(await still())) throw lost();
    await commit(db, [
      fence,
      // A concurrent cancel (another isolate past the lease) leaves no live row to flip: abort rather than re-stamp twice.
      guard("EXISTS (SELECT 1 FROM cutoff_changes WHERE id = ? AND cancelled_at IS NULL)", [row.id]),
      db.update(s.cutoffChanges).set({ cancelledAt: now, updatedBy: actorId, updatedAt: now } as never).where(eq(s.cutoffChanges.id, row.id)),
      ...rebase,
    ], lost);
    return { after, range, row, tomorrow };
  });
  await fx.evict?.();
  if (!notify) return;

  const first = out.row.fromDate > out.tomorrow ? out.row.fromDate : out.tomorrow;
  const time = cutoffTime(cutoffHourOn(first, out.after.baseCutoffHour, out.after.cutoffChanges));
  await announceCutoffChange(db, out.range, out.after, `cutoff_cancelled:${publicId}`, {
    newTime: time,
    fromDate: humanDate(first),
    untilDate: out.row.untilDate ? humanDate(out.row.untilDate) : "",
    outcome: `Changes close at ${time} the day before each delivery again.`,
  }, fx);
}

/**
 * One notice per customer. A temporary change goes to those with a scheduled delivery still to come in its range; a permanent one to
 * everyone with a running plan. Re-runnable: each notice is keyed `<dedupe>:<user>`.
 */
export async function announceCutoffChange(
  db: Db,
  range: Range,
  { timezone, weeklyCutoffs }: Pick<CutoffRules, "timezone" | "weeklyCutoffs">,
  dedupe: string,
  vars: { newTime: string; fromDate: string; untilDate: string; outcome: string },
  fx: CutoffEffects = {},
  /** Tells one food category's customers, whatever its cutoff, instead of every daily one. */
  category?: string,
): Promise<{ customers: number }> {
  const columns = { id: s.users.id, email: s.users.email, phone: s.users.phone, notifyEmail: s.users.notifyEmail, locale: s.users.locale, name: s.users.name, planType: s.plans.planType };
  // Pending orders are unconfirmed payments: their deliveries follow the new time too. One with no delivery coming is
  // an unfinished checkout, so it takes a delivery to count.
  const ongoing = inArray(s.orders.status, [...ONGOING]);
  const weekly = Object.keys(weeklyCutoffs);
  const daily = category ? eq(s.plans.foodCategory, category) : weekly.length ? notInArray(s.plans.foodCategory, weekly) : undefined;
  const tomorrow = addDaysIso(appTodayIso(timezone, fx.now), 1);
  const rows = range.untilDate
    ? await db.selectDistinct(columns).from(s.deliveries)
      .innerJoin(s.orders, eq(s.orders.id, s.deliveries.orderId))
      .innerJoin(s.users, eq(s.users.id, s.orders.userId))
      .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
      .where(and(daily, ongoing, eq(s.deliveries.status, "scheduled"), gte(s.deliveries.deliveryDate, tomorrow), between(s.deliveries.deliveryDate, range.fromDate, range.untilDate)))
    : await db.selectDistinct(columns).from(s.orders)
      .innerJoin(s.users, eq(s.users.id, s.orders.userId))
      .innerJoin(s.plans, eq(s.plans.id, s.orders.planId))
      .where(and(daily, or(
        inArray(s.orders.status, [...RUNNING]),
        and(ongoing, exists(db.select({ one: sql`1` }).from(s.deliveries)
          .where(and(eq(s.deliveries.orderId, s.orders.id), eq(s.deliveries.status, "scheduled"), gte(s.deliveries.deliveryDate, tomorrow))))),
      )));

  const customers = new Map<string, (typeof rows)[number]>();
  // Brand of the mail: HealthGrab only when every plan of theirs is a health plan.
  for (const r of rows) if (siteForPlanType(r.planType) !== "healthgrab" || !customers.has(r.id)) customers.set(r.id, r);

  const stmts: Stmt[] = [];
  for (const [userId, c] of customers) {
    stmts.push(...(await noticeStatementsD1(db, {
      event: "cutoff_changed",
      recipientId: userId,
      title: "Cutoff time update",
      body: vars.outcome,
      href: "/me/deliveries",
      data: { cutoff: { customerName: c.name || "there", ...vars }, ...orderBrand(c.planType) },
      dedupeKey: `${dedupe}:${userId}`,
    }, { now: fx.now, user: { id: c.id, email: c.email, phone: c.phone, notifyEmail: c.notifyEmail, locale: c.locale } })));
  }
  for (const part of chunks(stmts, ANNOUNCE_CHUNK)) await commit(db, part, lost);
  return { customers: customers.size };
}
