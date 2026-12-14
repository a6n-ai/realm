import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";


// One row per run of a scheduled job (lib/cron/jobs.ts), whether the scheduler or an admin
// started it. Settings → Scheduled jobs reads the latest rows to show last result and history.
export const cronRuns = sqliteTable("cron_runs", {
  ...updatableColumns("crn"),
  job: text("job").notNull(),
  // "schedule" (a scheduler) or "manual" (Run now in Settings).
  trigger: text("trigger").notNull(),
  startedAt: integer("started_at").notNull(),
  // Null while running (or if the process died mid-run).
  finishedAt: integer("finished_at"),
  ok: integer("ok", { mode: "boolean" }),
  // Small counts only (no customer data): what the run did.
  summary: text("summary", { mode: "json" }).$type<Record<string, number | string | null>>(),
  error: text("error"),
}, (t) => [index("cron_runs_job_started_idx").on(t.job, t.startedAt)]);
