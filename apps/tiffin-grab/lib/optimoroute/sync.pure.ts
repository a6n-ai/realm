import { addDaysIso } from "@foundry/commons/util/dates";
import type { PullResult } from "./pull.pure";
import type { PushResult } from "./push.pure";

export type SyncMode = "push" | "pull" | "both";

export type SyncDay = {
  date: string;
  push?: Pick<PushResult, "pushed" | "failed" | "staleCount">;
  pull?: Pick<PullResult, "matched" | "cleared">;
  error?: string;
};

export type SyncSummary = {
  mode: SyncMode;
  ran: boolean;
  skipped?: string;
  days: SyncDay[];
};

export function syncDates(todayIso: string, daysAhead: number): string[] {
  return Array.from({ length: Math.max(daysAhead, 0) }, (_, i) => addDaysIso(todayIso, i + 1));
}

export const MAX_DAYS_AHEAD = 14;

export function clampDays(raw: string | null): number {
  const n = Number.parseInt(raw ?? "1", 10);
  if (!Number.isFinite(n)) return 1;
  return Math.min(Math.max(n, 1), MAX_DAYS_AHEAD);
}

export function parseMode(raw: string | null): SyncMode {
  return raw === "pull" || raw === "both" ? raw : "push";
}
