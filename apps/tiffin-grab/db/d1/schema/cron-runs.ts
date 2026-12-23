import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const cronRunsDef = defineTable(
  "cron_runs",
  {
    ...c.updatable("crn"),
    publicId: c.alias("public_id", "id"),
    job: c.string("job", 255).notNull(),
    trigger: c.text("trigger").notNull(),
    startedAt: c.time("started_at").notNull(),
    finishedAt: c.time("finished_at"),
    ok: c.bool("ok"),
    summary: c.json<Record<string, number | string | null>>("summary"),
    error: c.text("error"),
  },
  (t) => [
    index("cron_runs_job_started_idx").on(t.job, t.startedAt),
  ],
);
