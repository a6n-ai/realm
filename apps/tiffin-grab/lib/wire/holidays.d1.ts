// Holidays as the app calls them: the PG function names, with the db, the signed-in staff member and the clients they may see bound here.
// The PG versions took the actor and `visible` as arguments; those slots are kept so an entry point only changes its import path, and ignored:
// both always come from the session.
import { AuthError } from "@foundry/commons";
import { asc, isNull } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { getSession } from "@/lib/auth/session.d1";
import { requirePermission } from "@/lib/auth/guards.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import * as admin from "@/lib/deliveries/calendar/holidays-admin";
import * as reads from "@/lib/deliveries/holidays.service.d1";
import { holidayHooksD1 } from "@/lib/deliveries/holidays.service.d1";
import { removeStopsBestEffort } from "@/lib/optimoroute/stops.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { appTodayIso } from "@/lib/dates/today";
import type { CutoffSettings } from "@/lib/settings/cutoff-hour";

async function who() {
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  return { userId: session.user.id, visible: await resolveSessionVisibleOrgIds(session) };
}

/** Declaring, changing and removing holidays needs holiday:write, checked here as well as by the action that calls it. */
async function writer() {
  await requirePermission({ holiday: ["write"] });
  return who();
}

async function reader() {
  await requirePermission({ holiday: ["read"] });
  return who();
}

function adminDeps(): admin.HolidayAdminDeps {
  return {
    ...d1CalendarDeps(db),
    today: async (now) => appTodayIso((await getAppSettingsD1(db)).timezone, now),
    async defaultCutoff() {
      const [[app], changes] = await Promise.all([
        db.select({ timezone: s.app.timezone, cutoffHour: s.app.cutoffHour }).from(s.app).limit(1),
        db.select({ fromDate: s.cutoffChanges.fromDate, untilDate: s.cutoffChanges.untilDate, hour: s.cutoffChanges.hour, createdAt: s.cutoffChanges.createdAt })
          .from(s.cutoffChanges).where(isNull(s.cutoffChanges.cancelledAt)).orderBy(asc(s.cutoffChanges.createdAt), asc(s.cutoffChanges.id)),
      ]);
      const base = await getAppSettingsD1(db);
      return { baseCutoffHour: app?.cutoffHour ?? base.cutoffHour, cutoffChanges: changes, timezone: app?.timezone ?? base.timezone, weekly: null } as CutoffSettings;
    },
  };
}

/** The OptimoRoute stops a closure leaves behind are removed after the commit; the count is what the staff message reports. */
async function withRoute<T extends { stops: { publicId: string; routeSyncedAt: number | null }[] }>(run: T): Promise<Omit<T, "stops"> & { removedFromRoute: number }> {
  const { stops, ...rest } = run;
  const { removed } = await removeStopsBestEffort(db, stops);
  return { ...rest, removedFromRoute: removed.length };
}

type Unused = unknown;

export const previewHoliday = async (input: Parameters<typeof admin.previewHoliday>[1], _visible?: Unused) => admin.previewHoliday(db, input, (await writer()).visible);

export async function createHoliday(input: Parameters<typeof admin.createHoliday>[1], _actorId?: Unused, _visible?: Unused) {
  const me = await writer();
  const out = await admin.createHoliday(db, input, me.userId, me.visible, adminDeps(), holidayHooksD1(db));
  return out.created ? { ...out, ...(await withRoute(out)) } : out;
}

export async function reapplyHoliday(id: string, _actorId?: Unused, _visible?: Unused) {
  const me = await writer();
  return withRoute(await admin.reapplyHoliday(db, id, me.userId, me.visible, adminDeps(), holidayHooksD1(db)));
}

export async function renameHoliday(id: string, rawName: string, _actorId?: Unused, _visible?: Unused) {
  const me = await writer();
  return admin.renameHoliday(db, id, rawName, me.userId, me.visible);
}

export async function removeHoliday(id: string, _actorId?: Unused, _visible?: Unused) {
  const me = await writer();
  const { stops, ...rest } = await admin.removeHoliday(db, id, me.userId, me.visible, adminDeps(), holidayHooksD1(db));
  await removeStopsBestEffort(db, stops);
  return rest;
}

export async function placeHolidayDay(deliveryId: string, fromDate: string, _actorId?: Unused, _visible?: Unused) {
  const me = await writer();
  return admin.placeHolidayDay(db, deliveryId, fromDate, me.userId, me.visible, d1CalendarDeps(db));
}

export async function dismissHolidayDay(deliveryId: string, _actorId?: Unused, _visible?: Unused) {
  const me = await writer();
  return admin.dismissHolidayDay(db, deliveryId, me.userId, me.visible);
}

export const getHolidayDetail = async (id: string, _visible?: Unused) => reads.getHolidayDetail(db, id, (await reader()).visible);
export const listHolidays = async (_visible?: Unused) => reads.listHolidays(db, (await reader()).visible);
export const listNeedsPlacing = async (_visible?: Unused) => reads.listNeedsPlacing(db, (await reader()).visible);
export const listDeclarableOrganizations = async (_visible?: Unused) => reads.listDeclarableOrganizations(db, (await reader()).visible);
export const holidaysOn = async (date: string, _visible?: Unused) => reads.holidaysOn(db, date, (await who()).visible);
export const holidayNamesForUser = (userId: string, from: string) => reads.holidayNamesForUser(db, userId, from);
export const checkoutHolidayDates = (from: string) => reads.checkoutHolidayDates(db, from);
export { holidayOutcome } from "@/lib/deliveries/holidays.service.d1";
export type { HolidayPreview, HolidayRun } from "@/lib/deliveries/calendar/holidays-admin";
