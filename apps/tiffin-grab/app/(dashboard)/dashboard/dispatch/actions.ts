"use server";

import { ValidationError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { parseIsoDate } from "@/lib/dates/iso-date";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { syncDay, type SyncResult } from "@/lib/caravan/sync.d1";
import type { DeliveryActivity, PushResult, RemoveResult } from "@/lib/optimoroute/push";
import type { PullResult } from "@/lib/optimoroute/pull";
import type { PullCompletionsResult } from "@/lib/optimoroute/completions";

// OptimoRoute is not part of the D1 build: the route planner is being replaced, so every dispatch action answers with this
// after the permission check. Restore the push, pull and driver code from the Postgres version if OptimoRoute stays.
const OFF = "OptimoRoute is switched off. Routes are planned outside the app for now.";
const WRITE = { guard: { delivery: ["write"] } } as const;
const off = async (): Promise<never> => {
  throw new ValidationError(OFF);
};

export async function pushDayAction(_date: string): Promise<ActionResult<PushResult>> {
  return staffAction(WRITE, off);
}

export async function pushUnassignedAction(_date: string, _orderNos: string[]): Promise<ActionResult<PushResult>> {
  return staffAction(WRITE, off);
}

export async function removeStopsAction(_date: string, _orderNos: string[]): Promise<ActionResult<RemoveResult>> {
  return staffAction(WRITE, off);
}

export async function pullRoutesAction(_date: string): Promise<ActionResult<PullResult>> {
  return staffAction(WRITE, off);
}

export async function pullCompletionsAction(_date: string): Promise<ActionResult<PullCompletionsResult>> {
  return staffAction(WRITE, off);
}

export async function reassignDriverAction(_orderNo: string, _date: string, _driverSerial: string): Promise<ActionResult> {
  return staffAction(WRITE, off);
}

export async function pushDeliveryAction(_orderNo: string, _date: string): Promise<ActionResult> {
  return staffAction(WRITE, off);
}

export async function getDeliveryActivitiesAction(_orderNo: string): Promise<ActionResult<{ activities: DeliveryActivity[] }>> {
  return staffAction({ guard: { delivery: ["read"] } }, off);
}

export async function removeDeliveryAction(_orderNo: string, _date: string): Promise<ActionResult> {
  return staffAction(WRITE, off);
}

const DISPATCH = "/dashboard/dispatch";

function requireDate(date: string): void {
  if (parseIsoDate(date) == null) throw new ValidationError("A YYYY-MM-DD date is required");
}

/** Sends the day's stops to Caravan and removes TiffinGrab ones no longer scheduled; safe to repeat. */
export async function sendToCaravanAction(date: string): Promise<ActionResult<SyncResult>> {
  return staffAction({ guard: { delivery: ["write"] }, revalidate: [DISPATCH] }, async () => {
    requireDate(date);
    return syncDay(db, date, await resolveSessionVisibleOrgIds(await getSession()));
  });
}
