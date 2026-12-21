import { NotFoundError, ValidationError, cutoffMsFor } from "@foundry/commons";
import { addDaysIso, isRealDate } from "@foundry/commons/util/dates";
import { and, asc, between, eq, exists, gt, gte, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { cutoffChanges, deliveries, orders, plans, users } from "@/db/schema";
import { isCutoffPassed } from "@/lib/dates/cutoff";
import { appTodayIso } from "@/lib/dates/today";
import { rebaseOpenCutoffs } from "@/lib/deliveries/cutoff-rebase";
import { humanDate } from "@/lib/deliveries/view";
import { cutoffTime } from "@/lib/deliveries/view/cutoff";
import { enqueueNotifications } from "@/lib/notifications/enqueue";
import { orderBrand } from "@/lib/notifications/events";
import { getAppSettings, readCutoffSettings, settingsCache } from "@/lib/settings";
import { cutoffAtFor, cutoffHourOn, cutoffSettingsFor } from "./cutoff-hour";
import { siteForPlanType } from "@/lib/brand";
import { cutoffMessage } from "@/lib/settings/cutoff-notice";
import { ONGOING, RUNNING } from "@/lib/orders/status";
import { ensureCutoffTemplates } from "@/lib/notifications/cutoff-template";
import type { CutoffRules } from "./cutoff-hour";

export type CutoffChangeInput = { fromDate: string; untilDate?: string | null; hour: number; notify?: boolean };
export type CutoffChangeView = { publicId: string; fromDate: string; untilDate: string | null; hour: number };

type Range = { fromDate: string; untilDate: string | null };

/** Changes that still govern a delivery to come. Today's delivery closed yesterday, so one ending today is over. */
export async function listCutoffChanges(): Promise<CutoffChangeView[]> {
  const today = appTodayIso((await getAppSettings()).timezone);
  return db.select({ publicId: cutoffChanges.publicId, fromDate: cutoffChanges.fromDate, untilDate: cutoffChanges.untilDate, hour: cutoffChanges.hour })
    .from(cutoffChanges)
    .where(and(isNull(cutoffChanges.cancelledAt), or(isNull(cutoffChanges.untilDate), gt(cutoffChanges.untilDate, today))))
    .orderBy(asc(cutoffChanges.fromDate), asc(cutoffChanges.createdAt));
}

export async function cutoffChangesPageData(): Promise<{ changes: CutoffChangeView[]; today: string }> {
  const [changes, { timezone }] = await Promise.all([listCutoffChanges(), getAppSettings()]);
  return { changes, today: appTodayIso(timezone) };
}

export async function createCutoffChange(input: CutoffChangeInput, actorId: bigint | null): Promise<{ publicId: string }> {
  const { fromDate, hour } = input;
  const untilDate = input.untilDate || null;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new ValidationError("Cutoff hour must be an integer 0–23");
  if (!isRealDate(fromDate) || (untilDate && !isRealDate(untilDate))) throw new ValidationError("Pick a valid date");
  if (untilDate && untilDate < fromDate) throw new ValidationError("The last date is before the first date");

  const publicId = await db.transaction(async (tx) => {
    const current = await readCutoffSettings(tx);
    if (fromDate < appTodayIso(current.timezone)) throw new ValidationError("The first date cannot be in the past");
    const now = Date.now();
    const closed = (date: string) =>
      isCutoffPassed(cutoffAtFor(date, cutoffSettingsFor(current, null)), now) || isCutoffPassed(cutoffMsFor(date, hour, current.timezone), now);
    if (closed(fromDate)) {
      let open = fromDate;
      while (closed(open)) open = addDaysIso(open, 1);
      throw new ValidationError(`Deliveries on ${humanDate(fromDate)} are already past a cutoff. Start from ${humanDate(open)}.`);
    }

    const [row] = await tx.insert(cutoffChanges)
      .values({ fromDate, untilDate, hour, createdBy: actorId, updatedBy: actorId })
      .returning({ publicId: cutoffChanges.publicId });
    await rebaseOpenCutoffs(await readCutoffSettings(tx), { fromDate, untilDate }, tx);

    if (input.notify !== false) {
      await announce(tx, { fromDate, untilDate }, current, `cutoff:${row!.publicId}`, {
        newTime: cutoffTime(hour),
        fromDate: humanDate(fromDate),
        untilDate: untilDate ? humanDate(untilDate) : "",
        outcome: cutoffMessage({ hour, fromDate, untilDate }),
      });
    }
    return row!.publicId;
  });
  await settingsCache.evictAll();
  return { publicId };
}

export async function cancelCutoffChange(publicId: string, actorId: bigint | null, notify = true): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(cutoffChanges)
      .where(and(eq(cutoffChanges.publicId, publicId), isNull(cutoffChanges.cancelledAt))).limit(1).for("update");
    if (!row) throw new NotFoundError("Cutoff change not found");
    const before = await readCutoffSettings(tx);
    const today = appTodayIso(before.timezone);
    if (row.untilDate && row.untilDate <= today) throw new ValidationError("This change has already ended");

    await tx.update(cutoffChanges).set({ cancelledAt: Date.now(), updatedBy: actorId }).where(eq(cutoffChanges.id, row.id));
    const after = await readCutoffSettings(tx);

    // Same rule as a new change: only tomorrow's cutoff can be past under one hour and ahead under the other.
    const tomorrow = addDaysIso(today, 1);
    const now = Date.now();
    const [was, will] = [cutoffAtFor(tomorrow, cutoffSettingsFor(before, null)), cutoffAtFor(tomorrow, cutoffSettingsFor(after, null))];
    if (was !== will && (isCutoffPassed(was, now) || isCutoffPassed(will, now))) {
      throw new ValidationError("Tomorrow's deliveries are past a cutoff. Cancel this change after midnight.");
    }

    const range = { fromDate: row.fromDate, untilDate: row.untilDate };
    await rebaseOpenCutoffs(after, range, tx);
    if (!notify) return;

    const first = row.fromDate > tomorrow ? row.fromDate : tomorrow;
    const time = cutoffTime(cutoffHourOn(first, after.baseCutoffHour, after.cutoffChanges));
    await announce(tx, range, after, `cutoff_cancelled:${publicId}`, {
      newTime: time,
      fromDate: humanDate(first),
      untilDate: row.untilDate ? humanDate(row.untilDate) : "",
      outcome: `Changes close at ${time} the day before each delivery again.`,
    });
  });
  await settingsCache.evictAll();
}

/**
 * One notice per customer. A temporary change goes to those with a scheduled delivery still to come in its range; a
 * permanent one to everyone with a running plan.
 */
export async function announce(
  tx: Tx,
  range: Range,
  { timezone, weeklyCutoffs }: CutoffRules,
  dedupe: string,
  vars: { newTime: string; fromDate: string; untilDate: string; outcome: string },
  /** Tells one food category's customers, whatever its cutoff, instead of every daily one. */
  category?: string,
): Promise<void> {
  const columns = { userId: users.id, name: users.name, planType: plans.planType };
  // Pending orders are unconfirmed payments: their deliveries follow the new time too. One with no delivery coming is
  // an unfinished checkout, so it takes a delivery to count.
  const ongoing = inArray(orders.status, [...ONGOING]);
  const weekly = Object.keys(weeklyCutoffs);
  const daily = category ? eq(plans.foodCategory, category) : weekly.length ? notInArray(plans.foodCategory, weekly) : undefined;
  const tomorrow = addDaysIso(appTodayIso(timezone), 1);
  const rows = range.untilDate
    ? await tx.selectDistinct(columns).from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(plans, eq(plans.id, orders.planId))
      .where(and(daily, ongoing, eq(deliveries.status, "scheduled"), gte(deliveries.deliveryDate, tomorrow), between(deliveries.deliveryDate, range.fromDate, range.untilDate)))
    : await tx.selectDistinct(columns).from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(plans, eq(plans.id, orders.planId))
      .where(and(daily, or(
        inArray(orders.status, [...RUNNING]),
        and(ongoing, exists(tx.select({ one: sql`1` }).from(deliveries)
          .where(and(eq(deliveries.orderId, orders.id), eq(deliveries.status, "scheduled"), gte(deliveries.deliveryDate, tomorrow))))),
      )));

  const customers = new Map<bigint, { name: string | null; planType: string }>();
  // Brand of the mail: HealthGrab only when every plan of theirs is a health plan.
  for (const r of rows) if (siteForPlanType(r.planType) !== "healthgrab" || !customers.has(r.userId)) customers.set(r.userId, r);

  await ensureCutoffTemplates(tx);
  await enqueueNotifications(tx, [...customers].map(([userId, c]) => ({
    event: "cutoff_changed" as const,
    recipientId: userId,
    title: "Cutoff time update",
    body: vars.outcome,
    href: "/me/deliveries",
    data: { cutoff: { customerName: c.name || "there", ...vars }, ...orderBrand(c.planType) },
    dedupeKey: `${dedupe}:${userId}`,
  })));
}
