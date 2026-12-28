/**
 * One-off: compares Postgres with the loaded D1 and exits 1 on any difference. Read-only on both sides.
 *
 *   DATABASE_URL=... pnpm exec tsx scripts/d1-copy/check.ts --local|--remote [-- extra wrangler args]
 */
import { execFileSync } from "node:child_process";
import { orderedTables, sourceDatabase, storedColumns, tableName } from "./shared";

const [target, ...extra] = process.argv.slice(2);
if (target !== "--local" && target !== "--remote") throw new Error("say --local or --remote");

function d1(query: string): Record<string, unknown>[] {
  const out = execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", target!, "--json", "-c", "wrangler.production.jsonc", ...extra.filter((a) => a !== "--"), "--command", query],
    { encoding: "utf8", maxBuffer: 1 << 28 },
  );
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}

const pg = sourceDatabase();
let failures = 0;

/** Rows as sorted "a|b|c" lines, so order and number-versus-string do not matter. */
const lines = (rows: Iterable<Record<string, unknown>>) => [...rows].map((r) => Object.values(r).map(String).join("|")).sort();

async function compare(label: string, pgQuery: string, d1Query: string) {
  const left = lines(await pg.unsafe(pgQuery));
  const right = lines(d1(d1Query));
  const same = left.length === right.length && left.every((l, i) => l === right[i]);
  if (!same) failures++;
  console.log(`${same ? "ok  " : "FAIL"} ${label}${same ? "" : `\n     postgres ${left.join(", ")}\n     d1       ${right.join(", ")}`}`);
}

async function main() {
  const tables = orderedTables();
  const counts = tables.map((t) => `select '${tableName(t)}' as t, count(*) as n from "${tableName(t)}"`);
  // D1 limits a compound select, so ask in small groups.
  for (let i = 0; i < counts.length; i += 5) {
    const group = counts.slice(i, i + 5).join(" union all ");
    await compare(`row counts ${i + 1}-${Math.min(i + 5, counts.length)}`, group, group);
  }

  // Every decimal column (money and rates): D1 holds value x 10^scale as an integer.
  const decimals = await pg`select table_name, column_name, numeric_scale from information_schema.columns where table_schema = 'public' and data_type = 'numeric'`;
  for (const t of tables) {
    for (const [, c] of storedColumns(t)) {
      const d = decimals.find((x) => x.table_name === tableName(t) && x.column_name === c.name);
      if (!d) continue;
      await compare(
        `total ${tableName(t)}.${c.name}`,
        `select coalesce(sum(round("${c.name}" * ${10 ** d.numeric_scale})), 0)::bigint from "${tableName(t)}"`,
        `select coalesce(sum("${c.name}"), 0) from "${tableName(t)}"`,
      );
    }
  }

  await compare(
    "payments by status and currency",
    `select status::text, currency, round(sum(amount) * 100)::bigint from payments group by 1, 2`,
    `select status, currency, sum(amount) from payments group by 1, 2`,
  );
  await compare(
    "ledger by direction, type and currency",
    `select direction::text, type::text, currency, round(sum(amount) * 100)::bigint from ledger_entries group by 1, 2, 3`,
    `select direction, type, currency, sum(amount) from ledger_entries group by 1, 2, 3`,
  );
  await compare(
    "coins per family",
    `select u.public_id, w.direction::text, sum(w.coins)::bigint from wallet_ledger w join users u on u.id = w.user_id group by 1, 2`,
    `select user_id, direction, sum(coins) from wallet_ledger group by 1, 2`,
  );
  await compare("bookings by status", `select status::text, count(*) from bookings group by 1`, `select status, count(*) from bookings group by 1`);

  const broken = d1("PRAGMA foreign_key_check");
  if (broken.length) failures++;
  console.log(`${broken.length ? "FAIL" : "ok  "} foreign keys${broken.length ? ` ${JSON.stringify(broken.slice(0, 10))}` : ""}`);

  if (failures) throw new Error(`${failures} check(s) failed`);
  console.log("copy matches");
}

main()
  .then(() => pg.end())
  .catch(async (e) => {
    console.error(e.message);
    process.exitCode = 1;
    await pg.end();
  });
