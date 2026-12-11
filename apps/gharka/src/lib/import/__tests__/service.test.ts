import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import * as XLSX from "xlsx";
import { sheets } from "../../../../scripts/lib/kitchen-fixture";
import { CATALOGUE_TABLES, type Sheets } from "../../../../scripts/lib/kitchen-sql";
import { actorOf, ensureTestOrg, insertUser } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import type { Actor } from "../../auth/actor";
import { importWorkbook } from "../service";

const workbook = (from: Sheets) => {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(from)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }));
};
const count = async (table: string) => (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

let owner: Actor;
beforeAll(async () => {
  await applyMigrations();
  await ensureTestOrg();
  owner = actorOf(await insertUser("owner@gharka.test", "owner"), "Owner", "owner");
});
const run = (bytes: Uint8Array, actor = owner) => importWorkbook(getDb(env), actor, bytes);

test("only an owner may import", async () => {
  expect(await run(workbook(sheets), { ...owner, role: "admin" })).toEqual({ ok: false, code: "not_owner" });
});

test("a file that is not the workbook is refused with the reason", async () => {
  expect(await run(workbook({ Other: [["x"]] }))).toMatchObject({ ok: false, code: "bad_workbook", reason: expect.stringContaining("sheet") });
});

test("a recipe line that names an unknown ingredient loads nothing", async () => {
  // Column 8 is "Ing key".
  const broken = structuredClone(sheets);
  const line = broken["Recipe Lines"].at(-1)!;
  line[8] = "no_such_ingredient";
  expect(await run(workbook(broken))).toMatchObject({ ok: false, code: "bad_workbook" });
  expect([await count("dishes"), await count("plans"), await count("ingredients")]).toEqual([0, 0, 0]);
});

test("a cell that looks like SQL is stored as text", async () => {
  const hostile = structuredClone(sheets);
  const name = "x'); DELETE FROM users; --";
  hostile.Ingredients.at(-1)![1] = name;
  expect(await run(workbook(hostile))).toMatchObject({ ok: true });
  expect((await env.DB.prepare("SELECT name FROM ingredients WHERE key = 'chicken'").first<{ name: string }>())!.name).toBe(name);
  expect(await count("users")).toBeGreaterThan(0);
  await env.DB.batch(CATALOGUE_TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

test("loads an empty catalogue once", async () => {
  expect(await run(workbook(sheets))).toMatchObject({ ok: true, counts: { dishes: 2, recipeLines: 3, mealSizes: 24 } });
  expect([await count("dishes"), await count("recipe_lines"), await count("meal_sizes")]).toEqual([2, 3, 24]);
  expect(await run(workbook(sheets))).toEqual({ ok: false, code: "has_data" });
});
