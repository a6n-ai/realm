/**
 * Copies the released menu week that db/seed.sql makes for next Monday onto the week after it, which is where the e2e
 * plan starts (a week of slack: no cutoff of the plan's first days has passed, whatever weekday the suite runs on).
 * Run by `pnpm test:e2e:setup` before the plan seed; safe to run twice.
 */
import { postgresOptions } from "@foundry/database";
import postgres from "postgres";
import { assertDisposableDb } from "../db/disposable-db";
import { e2ePlanStart } from "../db/test-dates";

async function main() {
  const url = assertDisposableDb(process.env.DATABASE_URL);
  const week = e2ePlanStart();
  const sql = postgres(url, { ...postgresOptions, prepare: false, max: 1 });
  try {
    const [done] = await sql`select 1 from menu_weeks where week_start = ${week}::date`;
    if (done) return console.log("e2e menu week already there", week);
    const [src] = await sql`select id from menu_weeks where status = 'released' order by week_start limit 1`;
    if (!src) throw new Error("db/seed.sql made no released menu week to copy");
    const [created] = await sql`
      insert into menu_weeks (public_id, created_at, updated_at, week_start, status, order_cutoff)
      values ('mnw_' || to_char(${week}::date, 'yyyymmdd'), (extract(epoch from now()) * 1000)::bigint, (extract(epoch from now()) * 1000)::bigint,
              ${week}::date, 'released', (extract(epoch from ((${week}::date - interval '1 day') at time zone 'utc')) * 1000)::bigint)
      returning id`;
    await sql`
      insert into menu_items (public_id, created_at, updated_at, menu_week_id, day_of_week, category_id, dish_id, is_default, position)
      select 'mni_' || substr(md5(random()::text || mi.id::text), 1, 10), (extract(epoch from now()) * 1000)::bigint, (extract(epoch from now()) * 1000)::bigint,
             ${created!.id}, mi.day_of_week, mi.category_id, mi.dish_id, mi.is_default, mi.position
      from menu_items mi where mi.menu_week_id = ${src.id}`;
    console.log("e2e menu week created", week);
  } finally {
    await sql.end();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
