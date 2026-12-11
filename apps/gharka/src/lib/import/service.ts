// TEMPORARY: the first workbook import from the app, for an owner whose computer cannot run
// scripts/import-kitchen.ts. Delete this folder, routes/app/staff/settings/import.tsx and the two
// "import" entries in the settings pages once production has its catalogue.
import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import { kitchenSql, type Sheets } from "../../../scripts/lib/kitchen-sql";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";

export type ImportResult =
  | { ok: true; counts: Record<string, number> }
  | { ok: false; code: "not_owner" | "has_data" }
  | { ok: false; code: "bad_workbook"; reason: string };

const bad = (reason: string) => ({ ok: false, code: "bad_workbook", reason }) as const;

/** Loads the workbook into an empty catalogue, all of it or none. */
export async function importWorkbook(db: CrmDb, actor: Actor, bytes: Uint8Array, now = Date.now()): Promise<ImportResult> {
  if (!actor.role.split(",").some((r) => r.trim() === "owner")) return { ok: false, code: "not_owner" };
  const org = actor.organizationId;
  const [used] = await db.all<{ n: number }>(sql`SELECT (SELECT count(*) FROM dishes WHERE organization_id = ${org})
    + (SELECT count(*) FROM meal_sizes WHERE organization_id = ${org}) + (SELECT count(*) FROM dish_categories WHERE organization_id = ${org}) AS n`);
  if (used.n !== 0) return { ok: false, code: "has_data" };

  let built: ReturnType<typeof kitchenSql>;
  try {
    const XLSX = await import("xlsx");
    const book = XLSX.read(bytes, { type: "array", cellDates: true });
    const sheets: Sheets = Object.fromEntries(book.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true, defval: null })]));
    built = kitchenSql(sheets, org, now);
  } catch (e) {
    return bad(e instanceof Error ? e.message : String(e));
  }

  try {
    await atomic(db, () => [
      ...built.statements.map((s) => sql.raw(s)),
      // A line naming an unknown dish or ingredient drops out of its join without an error: json() of a
      // plain word raises, which rolls the whole batch back.
      sql`SELECT CASE WHEN (SELECT count(*) FROM recipe_lines WHERE organization_id = ${org}) <> ${built.counts.recipeLines} THEN json('missing') END`,
      sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
        VALUES (${newId("aud")}, ${now}, ${actor.userId}, ${org}, 'catalogue.import', ${actor.userId}, ${org}, ${JSON.stringify(built.counts)})`,
    ]);
  } catch (e) {
    for (let x = e as { message?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) {
      if (/malformed JSON/i.test(x.message ?? "")) return bad("A recipe line names a dish or ingredient that is not in the workbook.");
      // Two submits at once both pass the empty check; the second loses on a unique key.
      if (/UNIQUE constraint/i.test(x.message ?? "")) return { ok: false, code: "has_data" };
    }
    throw e;
  }
  return { ok: true, counts: built.counts };
}
