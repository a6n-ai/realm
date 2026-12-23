"use server";

import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action.d1";
import { getSession } from "@/lib/auth/session.d1";
import { humanDate } from "@/lib/deliveries/view";
import { createHoliday, dismissHolidayDay, placeHolidayDay, reapplyHoliday, removeHoliday, renameHoliday, type HolidayPreview, type HolidayRun } from "@/lib/wire/holidays.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { currentUserId } from "@/lib/services/session-user.d1";

const OPTS: StaffActionOpts = { guard: { holiday: ["write"] }, revalidate: [["/dashboard/settings/holidays", "layout"]] };

// The permission is checked by staffAction; which organizations the caller may touch is enforced again inside the service.
async function visibleOrgs() {
  return resolveSessionVisibleOrgIds(await getSession());
}

const plural = (n: number) => `${n} ${n === 1 ? "delivery" : "deliveries"}`;
const and = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? ""));

function runLine(lead: string, run: Pick<HolidayRun, "closed" | "needsPlacing" | "failed"> & { removedFromRoute?: number }): string {
  const parts = [`${lead} ${plural(run.closed)} closed, ${run.closed - run.needsPlacing} added back at the end of the plan.`];
  if (run.needsPlacing > 0) parts.push(`${run.needsPlacing} waiting under Needs placing.`);
  if (run.removedFromRoute) parts.push(`${run.removedFromRoute} removed from today's route.`);
  if (run.failed.length > 0) parts.push(`Could not close: ${run.failed.join(", ")}. Re-apply to retry.`);
  return parts.join(" ");
}

export async function createHolidayAction(
  input: { organizationId: string; date: string; endDate?: string; name: string; notify: boolean; confirmToday?: boolean },
): Promise<ActionResult<{ preview?: HolidayPreview }>> {
  return staffAction(OPTS, async (): Promise<{ message?: string; preview?: HolidayPreview }> => {
    const visible = await visibleOrgs();
    const out = await createHoliday({ ...input, confirmToday: input.confirmToday ?? false }, await currentUserId(), visible);
    if (!out.created) return { preview: out.preview };
    const saved = out.days > 1 ? `Holiday saved for ${out.days} days.` : "Holiday saved.";
    const skipped = out.skipped > 0 ? ` ${out.skipped} ${out.skipped === 1 ? "day was" : "days were"} already declared.` : "";
    return { message: runLine(saved + skipped, out) };
  });
}

export async function reapplyHolidayAction(publicId: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const visible = await visibleOrgs();
    return runLine("Re-applied.", await reapplyHoliday(publicId, await currentUserId(), visible));
  });
}

export async function renameHolidayAction(publicId: string, name: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const visible = await visibleOrgs();
    await renameHoliday(publicId, name, await currentUserId(), visible);
    return "Holiday renamed";
  });
}

export async function removeHolidayAction(publicId: string): Promise<ActionResult<{ removed: boolean }>> {
  return staffAction(OPTS, async () => {
    const visible = await visibleOrgs();
    const { restored, left, failed, removed, stillOwed } = await removeHoliday(publicId, await currentUserId(), visible);
    const kept = left > 0 ? `, left ${left} with their extra day in place (already changed, or past cutoff)` : "";
    const owed = stillOwed > 0 ? `${stillOwed} ${stillOwed === 1 ? "day" : "days"} still need placing; place them, then remove again.` : "";
    const why = failed.length > 0 ? `Could not undo: ${failed.join(", ")}.${owed ? ` ${owed}` : ""}` : owed || (removed ? "" : "A delivery was closed for it while removing.");
    const tail = removed ? "" : ` ${why}${stillOwed > 0 && failed.length === 0 ? "" : " Remove again to finish."}`;
    return { removed, message: `${removed ? "Holiday removed." : "Holiday kept for now."} Restored ${plural(restored)}${kept}.${tail}` };
  });
}

export async function placeHolidayDayAction(deliveryPublicId: string, fromDate: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const visible = await visibleOrgs();
    const dates = await placeHolidayDay(deliveryPublicId, fromDate, await currentUserId(), visible);
    return `Placed on ${and(dates.map(humanDate))}.`;
  });
}

export async function dismissHolidayDayAction(deliveryPublicId: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const visible = await visibleOrgs();
    await dismissHolidayDay(deliveryPublicId, await currentUserId(), visible);
    return "Dismissed. It won't be placed.";
  });
}
