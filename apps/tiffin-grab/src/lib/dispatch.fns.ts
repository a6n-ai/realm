import { createServerFn } from "@tanstack/react-start";
import { zonedDateIso } from "@foundry/commons";
import { z } from "zod";
import { db } from "@/db/d1/client";
import { caravanConnection } from "@/lib/caravan/connection";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { parseIsoDate } from "@/lib/dates/iso-date";
import { requestNow } from "@/lib/dates/request-now";
import { d1CalendarDeps } from "@/lib/deliveries/calendar/deps.d1";
import { holidaysOn } from "@/lib/wire/holidays.d1";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { getOptimoRouteStatus } from "@/lib/optimoroute/config";
import { buildDispatchRows, listKnownDrivers } from "@/lib/optimoroute/drivers.d1";
import type { DispatchRow, KnownDriver } from "@/lib/optimoroute/drivers.pure";
import { buildDayLedger } from "@/lib/optimoroute/ledger.d1";
import type { DayLedger } from "@/lib/optimoroute/ledger.pure";
import { guard } from "./guarded";

type Closed = { name: string; organizationName: string }[];
type DayResult =
  | { state: "unconfigured"; date: string; today: string; closed: Closed }
  | { state: "unreachable"; date: string; today: string; closed: Closed; message: string }
  | { state: "ok"; date: string; today: string; closed: Closed; ledger: DayLedger; exportRows: DispatchRow[]; caravanConnected: boolean };
type DriversResult =
  | { state: "ok"; date: string; today: string; rows: DispatchRow[]; drivers: KnownDriver[] }
  | { state: "unavailable"; date: string; today: string; message: string };

const query = (raw: unknown) => z.object({ date: z.string().optional() }).parse(raw);
const message = (e: unknown) => (e instanceof Error ? e.message : "Unknown error");
// Phones are not rendered (or searchable) client-side without customer:read, so they never reach the browser.
const withoutPhones = <T extends { phone: string | null }>(rows: T[]): T[] => rows.map((r) => ({ ...r, phone: null }));

export const loadDispatchDay = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ delivery: ["read"] });
    const [{ timezone }, status] = await Promise.all([getAppSettings(), getOptimoRouteStatus()]);
    const today = zonedDateIso(requestNow(), timezone);
    const date = parseIsoDate(data.date) ?? today;
    const visible = await resolveSessionVisibleOrgIds(await getSession());
    const closed = (await holidaysOn(date, visible)).map((h) => ({ name: h.name, organizationName: h.organizationName }));
    if (!status.installed || !status.hasApiKey) return { state: "unconfigured", date, today, closed } as DayResult;
    try {
      const caravan = await caravanConnection.status();
      let [ledger, exportRows] = await Promise.all([buildDayLedger(db, date, today, visible), buildDispatchRows(db, d1CalendarDeps(db), date, visible)]);
      if (!(await can({ customer: ["read"] }))) {
        ledger = { ...ledger, rows: withoutPhones(ledger.rows) };
        exportRows = withoutPhones(exportRows);
      }
      return { state: "ok", date, today, closed, ledger, exportRows, caravanConnected: caravan.connected } as DayResult;
    } catch (e) {
      return { state: "unreachable", date, today, closed, message: message(e) } as DayResult;
    }
  });

export const loadDispatchDrivers = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ delivery: ["read"] });
    const { timezone } = await getAppSettings();
    const today = zonedDateIso(requestNow(), timezone);
    const date = parseIsoDate(data.date) ?? today;
    const visible = await resolveSessionVisibleOrgIds(await getSession());
    try {
      const [found, drivers] = await Promise.all([buildDispatchRows(db, d1CalendarDeps(db), date, visible), listKnownDrivers(db)]);
      const rows = (await can({ customer: ["read"] })) ? found : withoutPhones(found);
      return { state: "ok", date, today, rows, drivers } as DriversResult;
    } catch (e) {
      return { state: "unavailable", date, today, message: message(e) } as DriversResult;
    }
  });
