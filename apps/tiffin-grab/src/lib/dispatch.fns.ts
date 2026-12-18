import { createServerFn } from "@tanstack/react-start";
import { zonedDateIso } from "@foundry/commons";
import { z } from "zod";
import { getSession } from "@/lib/auth/session.d1";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs.d1";
import { parseIsoDate } from "@/lib/dates/iso-date";
import { requestNow } from "@/lib/dates/request-now";
import { holidaysOn } from "@/lib/wire/holidays.d1";
import { getAppSettings } from "@/lib/wire/settings.d1";
import type { DispatchRow, KnownDriver } from "@/lib/optimoroute/drivers";
import type { DayLedger } from "@/lib/optimoroute/ledger";
import { guard } from "./guarded";

type Closed = { name: string; organizationName: string }[];
type DayResult =
  | { state: "unconfigured"; date: string; today: string; closed: Closed }
  | { state: "unreachable"; date: string; today: string; closed: Closed; message: string }
  | { state: "ok"; date: string; today: string; closed: Closed; ledger: DayLedger; exportRows: DispatchRow[] };
type DriversResult =
  | { state: "ok"; date: string; today: string; rows: DispatchRow[]; drivers: KnownDriver[] }
  | { state: "unavailable"; date: string; today: string; message: string };

const query = (raw: unknown) => z.object({ date: z.string().optional() }).parse(raw);
// OptimoRoute is not part of the D1 build: the route planner is being replaced, so the Dispatch page reports it as not set up and
// still lists the holidays that close the day. The ledger and driver roster return when a planner is wired in.
export const loadDispatchDay = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }): Promise<DayResult> => {
    await guard({ delivery: ["read"] });
    const { timezone } = await getAppSettings();
    const today = zonedDateIso(requestNow(), timezone);
    const date = parseIsoDate(data.date) ?? today;
    const visible = await resolveSessionVisibleOrgIds(await getSession());
    const closed = (await holidaysOn(date, visible)).map((h) => ({ name: h.name, organizationName: h.organizationName }));
    return { state: "unconfigured" as const, date, today, closed };
  });

export const loadDispatchDrivers = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }): Promise<DriversResult> => {
    await guard({ delivery: ["read"] });
    const { timezone } = await getAppSettings();
    const today = zonedDateIso(requestNow(), timezone);
    const date = parseIsoDate(data.date) ?? today;
    return { state: "unavailable" as const, date, today, message: "OptimoRoute is switched off. Routes are planned outside the app for now." };
  });
