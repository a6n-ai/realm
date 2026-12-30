import { sql } from "drizzle-orm";

/** Every row carries the single app row's id. SQLite cannot put a subquery in a column default, so it goes in the insert. */
export const currentAppId = () => sql`(SELECT id FROM app ORDER BY created_at LIMIT 1)` as unknown as string;
