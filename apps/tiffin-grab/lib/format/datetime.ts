import { parseIsoDateUtc } from "@foundry/commons";
import { dateTimeFormat } from "@foundry/commons/util/intl-format";
import { addDaysIso } from "@foundry/commons/util/dates";

type AbsoluteMode = "date" | "datetime" | "time";

const PRESETS: Record<AbsoluteMode, Intl.DateTimeFormatOptions> = {
  date: { year: "numeric", month: "short", day: "numeric" },
  datetime: { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
  time: { hour: "numeric", minute: "2-digit" },
};

type FormatEpochOpts =
  | { mode: "relative"; locale?: string }
  // timeZone is REQUIRED: omitting it silently formats in the runtime's zone (the server's during SSR).
  | { mode?: AbsoluteMode; timeZone: string; withZone?: boolean; locale?: string };

export function formatEpoch(ms: number, opts: FormatEpochOpts): string {
  if (opts.mode === "relative") {
    const { locale = "en-US" } = opts;
    const diff = ms - Date.now();
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    const mins = Math.round(diff / 60000);
    if (Math.abs(mins) < 60) return rtf.format(mins, "minute");
    const hours = Math.round(mins / 60);
    if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
    return rtf.format(Math.round(hours / 24), "day");
  }
  // Locale defaults to a fixed "en-US" rather than the runtime's own default: leaving it
  // undefined lets Intl fall back to the server process's locale during SSR and the browser's
  // OS/user locale on the client, which can disagree on field order ("Sun, 19 Jul 2026" vs
  // "Sun, Jul 19, 2026") and trips a hydration mismatch.
  const { mode = "datetime", timeZone, withZone, locale = "en-US" } = opts;
  return dateTimeFormat(locale, {
    ...PRESETS[mode],
    timeZone,
    ...(withZone ? { timeZoneName: "short" } : {}),
  }).format(ms);
}

const DATE_ONLY_PRESETS = {
  long: { year: "numeric", month: "short", day: "numeric" },
  short: { month: "short", day: "numeric" },
  weekday: { weekday: "short", year: "numeric", month: "short", day: "numeric" },
  weekdayLong: { weekday: "long" },
  weekdayShort: { weekday: "short" },
  weekdayMd: { weekday: "short", month: "short", day: "numeric" },
  fullDate: { weekday: "long", month: "long", day: "numeric" },
  monthDay: { month: "long", day: "numeric" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

/**
 * `timeZone: "UTC"` is deliberately not a parameter: the app timezone would shift the day (2026-07-16 renders as Jul 15
 * in Toronto).
 */
export function formatDateOnly(
  iso: string,
  opts: { mode?: keyof typeof DATE_ONLY_PRESETS; locale?: string } = {},
): string {
  const { mode = "long", locale = "en-US" } = opts;
  return dateTimeFormat(locale, {
    ...DATE_ONLY_PRESETS[mode],
    timeZone: "UTC",
  }).format(parseIsoDateUtc(iso));
}

export function formatMenuWeekRange(weekStart: string, locale = "en-US"): string {
  const endIso = addDaysIso(weekStart, 6);
  return `${formatDateOnly(weekStart, { mode: "short", locale })} – ${formatDateOnly(endIso, { mode: "short", locale })}`;
}
