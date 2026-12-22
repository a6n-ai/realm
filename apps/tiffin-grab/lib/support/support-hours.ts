import { dateTimeFormat } from "@foundry/commons/util/intl-format";
import { DAY_NAMES } from "@foundry/commons/util/dates";

import type { DayHours, SupportHours } from "@/db/schema/app.types";

export type { DayHours, SupportHours };

export const SUPPORT_HOURS_DEFAULT: SupportHours = { days: Array(7).fill(null), replyWithinHours: null };

/** Display order: the week starts on Monday. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Stored or submitted value → a safe config. Throws on a bad window so a save can't store one. */
export function parseSupportHours(raw: unknown): SupportHours {
  const src = (raw ?? {}) as Partial<SupportHours>;
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = Array.isArray(src.days) ? src.days[i] : null;
    if (d == null) return null;
    if (!HHMM.test(d.open) || !HHMM.test(d.close)) throw new Error(`${DAY_NAMES[i]}: enter both times`);
    if (minutes(d.close) <= minutes(d.open)) throw new Error(`${DAY_NAMES[i]}: closing time must be after opening time`);
    return { open: d.open, close: d.close };
  });
  const r = src.replyWithinHours;
  if (r != null && (!Number.isInteger(r) || r < 1 || r > 168)) throw new Error("Reply time must be a whole number of hours from 1 to 168");
  return { days, replyWithinHours: r ?? null };
}

export function formatTime(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2));
  const m = hhmm.slice(3);
  return `${h % 12 || 12}${m === "00" ? "" : `:${m}`} ${h < 12 ? "am" : "pm"}`;
}

function nowIn(timezone: string, now: number): { day: number; minute: number } {
  const parts = dateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: DAY_NAMES.indexOf(get("weekday")), minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

export type SupportHoursView = {
  open: boolean;
  /** "Open now until 6 pm" / "Closed now. Opens Mon at 9 am". */
  status: string;
  /** The second half of `status` on its own: "Until 6 pm today" / "Opens Mon at 9 am". */
  detail: string;
  /** "We usually reply within 2 hours", when promised. */
  reply: string | null;
  week: { day: string; hours: string; today: boolean; open: boolean }[];
  /** The week with same-hours neighbours merged: "Mon – Fri", "Sat", "Sun". */
  groups: { days: string; hours: string; open: boolean }[];
};

/** Mon-first rows, and the same week with same-hours neighbours merged. `today` is -1 when no day should be marked. */
function weekRows(cfg: SupportHours, today: number): Pick<SupportHoursView, "week" | "groups"> {
  const week = WEEK_ORDER.map((i) => {
    const d = cfg.days[i];
    return { day: DAY_NAMES[i], hours: d ? `${formatTime(d.open)} – ${formatTime(d.close)}` : "Closed", today: i === today, open: d != null };
  });
  const groups: SupportHoursView["groups"] = [];
  const runs: string[][] = [];
  for (const r of week) {
    if (groups.at(-1)?.hours === r.hours) runs.at(-1)!.push(r.day);
    else {
      groups.push({ days: "", hours: r.hours, open: r.open });
      runs.push([r.day]);
    }
  }
  groups.forEach((g, i) => (g.days = runs[i].length > 1 ? `${runs[i][0]} – ${runs[i].at(-1)}` : runs[i][0]));

  return { week, groups };
}

/** The week in one line for public pages, which are cached: no "open now", which would go stale. null until staff set a day. */
export function publicHoursLine(cfg: SupportHours): string | null {
  if (cfg.days.every((d) => d == null)) return null;
  return weekRows(cfg, -1).groups.map((g) => `${g.days} ${g.hours}`).join(" · ");
}

/** What the customer is told about support availability. null until staff set at least one day. */
export function supportHoursView(cfg: SupportHours, timezone: string, now = Date.now()): SupportHoursView | null {
  if (cfg.days.every((d) => d == null)) return null;
  const { day, minute } = nowIn(timezone, now);
  const today = cfg.days[day];
  const open = today != null && minute >= minutes(today.open) && minute < minutes(today.close);

  let detail: string;
  if (open) detail = `Until ${formatTime(today.close)} today`;
  else if (today && minute < minutes(today.open)) detail = `Opens today at ${formatTime(today.open)}`;
  else {
    // At least one day is set, so some offset 1..7 always hits.
    const offset = [1, 2, 3, 4, 5, 6, 7].find((o) => cfg.days[(day + o) % 7] != null)!;
    const next = (day + offset) % 7;
    detail = `Opens ${offset === 1 ? "tomorrow" : DAY_NAMES[next]} at ${formatTime(cfg.days[next]!.open)}`;
  }

  const { week, groups } = weekRows(cfg, day);
  const n = cfg.replyWithinHours;
  return {
    open,
    status: open ? `Open now until ${formatTime(today.close)}` : `Closed now. ${detail}`,
    detail,
    reply: n == null ? null : `We usually reply within ${n} ${n === 1 ? "hour" : "hours"} during support hours`,
    week,
    groups,
  };
}

/** The public hours line with the site's zone name, e.g. "Mon to Fri 9 am to 5 pm (ET)"; null while no hours are set. */
export function publicHoursText(cfg: SupportHours, timezone: string): string | null {
  const line = publicHoursLine(cfg);
  if (!line) return null;
  const zone = dateTimeFormat("en-CA", { timeZone: timezone, timeZoneName: "shortGeneric" }).formatToParts(0).find((p) => p.type === "timeZoneName")?.value;
  return zone ? `${line} (${zone})` : line;
}
