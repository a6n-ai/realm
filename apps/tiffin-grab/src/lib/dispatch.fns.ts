import { createServerFn } from "@tanstack/react-start";
import { zonedDateIso } from "@foundry/commons";
import { z } from "zod";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { parseIsoDate } from "@/lib/dates/iso-date";
import { requestNow } from "@/lib/dates/request-now";
import { holidaysOn } from "@/lib/deliveries/holidays.service";
import { getOptimoRouteStatus } from "@/lib/optimoroute/config";
import { buildDispatchRows, listKnownDrivers } from "@/lib/optimoroute/drivers";
import { buildDayLedger } from "@/lib/optimoroute/ledger";
import { getAppSettings } from "@/lib/settings";
import { guard } from "./guarded";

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
    if (!status.installed || !status.hasApiKey) return { state: "unconfigured" as const, date, today, closed };
    try {
      let [ledger, exportRows] = await Promise.all([buildDayLedger(date, today, visible), buildDispatchRows(date)]);
      if (!(await can({ customer: ["read"] }))) {
        ledger = { ...ledger, rows: withoutPhones(ledger.rows) };
        exportRows = withoutPhones(exportRows);
      }
      return { state: "ok" as const, date, today, closed, ledger, exportRows };
    } catch (e) {
      return { state: "unreachable" as const, date, today, closed, message: message(e) };
    }
  });

export const loadDispatchDrivers = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ delivery: ["read"] });
    const { timezone } = await getAppSettings();
    const today = zonedDateIso(requestNow(), timezone);
    const date = parseIsoDate(data.date) ?? today;
    try {
      const [found, drivers] = await Promise.all([buildDispatchRows(date), listKnownDrivers()]);
      const rows = (await can({ customer: ["read"] })) ? found : withoutPhones(found);
      return { state: "ok" as const, date, today, rows, drivers };
    } catch (e) {
      return { state: "unavailable" as const, date, today, message: message(e) };
    }
  });
