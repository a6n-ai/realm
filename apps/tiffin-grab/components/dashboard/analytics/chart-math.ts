import type { ReactNode } from "react";
import { currencySymbol } from "@/lib/format/currency";
import { slotTone, type Tone } from "@/lib/analytics/tone";

export { slotTone, type Tone };
export type Part = { label: string; value: number; tone?: Tone; href?: string; icon?: ReactNode };
export type SharedPart = Part & { share: number; color: string };

export const TONE_COLOR: Record<Exclude<Tone, "chart">, string> = {
  c1: "var(--chart-1)",
  c2: "var(--chart-2)",
  c3: "var(--chart-3)",
  c4: "var(--chart-4)",
  c5: "var(--chart-5)",
  success: "var(--chart-good)",
  warning: "var(--chart-warn)",
  destructive: "var(--chart-bad)",
  muted: "var(--muted-foreground)",
};

export const DONUT_PX = 176;
export const DONUT_INNER = "62%";
export const DONUT_OUTER = "95%";
export const DONUT_VALUE_CLASS = "fill-foreground text-2xl font-bold tabular-nums";
export const DONUT_CAPTION_CLASS = "fill-muted-foreground text-xs";

/** All five chart slots are categorical; status uses --chart-good/warn/bad. */
export const chartColor = (i: number) => `var(--chart-${(i % 5) + 1})`;

/** Largest-remainder rounding, so shares add to exactly 100. */
function shares(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => [r - Math.floor(r), i] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => {
      if (left-- > 0) out[i]! += 1;
    });
  return out;
}

/** Folds the tail into "Other". */
export function foldParts(input: Part[], max = 5): SharedPart[] {
  const parts = input.filter((p) => p.value > 0);
  let kept = parts;
  if (parts.length > max) {
    const sorted = parts.toSorted((a, b) => b.value - a.value);
    const head = sorted.slice(0, max - 1);
    const rest = sorted.slice(max - 1);
    kept = [
      ...parts.filter((p) => head.includes(p)),
      { label: "Other", value: rest.reduce((s, p) => s + p.value, 0), tone: "muted" },
    ];
  }
  const pct = shares(kept.map((p) => p.value));
  const isStatus = (p: Part) => !!p.tone && p.tone !== "chart";
  // A status donut must not use the orange that reads as warning.
  let cat = kept.some((p) => p.tone === "success" || p.tone === "warning" || p.tone === "destructive") ? 1 : 0;
  return kept.map((p, i) => ({
    ...p,
    share: pct[i]!,
    color: isStatus(p) ? TONE_COLOR[p.tone as keyof typeof TONE_COLOR] : chartColor(cat++),
  }));
}

export const HEAT_STEPS = 5;

/** 0 for an empty cell, else 1..steps. */
export function heatBucket(value: number | null | undefined, min: number, max: number, steps = HEAT_STEPS): number {
  if (value == null || value <= 0) return 0;
  if (max <= min) return steps;
  return Math.min(steps, Math.max(1, Math.ceil(((value - min) / (max - min)) * steps) || 1));
}

export const heatIsDense = (bucket: number) => bucket >= 4;

export const heatOpacity = (bucket: number, steps = HEAT_STEPS) => (bucket === 0 ? 0 : 0.15 + (0.85 * bucket) / steps);

/** A lone leftover row is shown, not folded. */
export function topWithOther<T extends Record<string, string | number>>(
  rows: T[],
  labelKey: string,
  valueKey: string,
  limit = 8,
): Record<string, string | number>[] {
  // All-zero means empty.
  const sorted = rows.filter((r) => Number(r[valueKey]) > 0).sort((a, b) => Number(b[valueKey]) - Number(a[valueKey]));
  if (sorted.length <= limit + 1) return sorted;
  const rest = sorted.slice(limit);
  return [
    ...sorted.slice(0, limit),
    { [labelKey]: "Other", [valueKey]: rest.reduce((s, r) => s + Number(r[valueKey]), 0) },
  ];
}

export const ROW_HEIGHT = 36;
export const rankedHeight = (rows: number) => Math.max(3, rows) * ROW_HEIGHT;

export function positionalConfig(series: { label: string }[]) {
  return Object.fromEntries(series.map((s, i) => [`s${i}`, { label: s.label, color: chartColor(i) }]));
}

const STEPS = [1, 2, 5, 10];

function axisStep(max: number, intervals: number): number {
  if (!(max > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(max / intervals));
  return (STEPS.map((m) => m * mag).find((s) => Math.ceil(max / s) <= intervals) ?? 10 * mag);
}

export function axisTicks(max: number, integer = false, intervals = 5): number[] {
  let step = axisStep(max, intervals);
  if (integer) step = Math.max(1, Math.ceil(step));
  const top = Math.max(1, Math.ceil(max / step)) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

/** The decimal only appears under $3k scales. */
export function moneyTick(v: number, currency: string): string {
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  const symbol = currencySymbol(currency);
  if (a < 1000) return `${sign}${symbol}${Math.round(a)}`;
  return `${sign}${symbol}${Number((a / 1000).toFixed(1))}k`;
}

/** Recharts `interval`: about every 4th day labelled on a 30-day chart. */
export const tickEvery = (points: number) => Math.max(0, Math.ceil(points / 8) - 1);

export function truncateLabel(v: unknown, max = 18): string {
  const s = String(v ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Rounded up so wide capitals still fit. */
export const LABEL_CHAR_PX = 7;

/** Keeps the label's start visible in right-aligned axis text. */
export const fitLabel = (v: unknown, widthPx: number): string =>
  truncateLabel(v, Math.max(4, Math.floor(widthPx / LABEL_CHAR_PX)));

export function signedTicks(min: number, max: number): number[] {
  const step = axisStep(Math.max(max, -min, 1) * 2, 6) / 1;
  const lo = Math.floor(Math.min(min, 0) / step) * step;
  const hi = Math.ceil(Math.max(max, 0) / step) * step;
  return Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
}

/** The first days average over the days available. */
export function trailingAverage(values: number[], window = 7): number[] {
  let sum = 0;
  return values.map((v, i) => {
    sum += v;
    if (i >= window) sum -= values[i - window]!;
    return sum / Math.min(i + 1, window);
  });
}

export { calendarWeeks } from "@/lib/analytics/calendar";
