import type { TableDef } from "@foundry/database/factory";
import { loadIdMaps, type Plan, type Source } from "./core";

export type SpotResult = { table: string; checked: number; mismatches: string[]; skipped?: string };

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, sortKeys(x)]));
  return v;
}
const ms = (v: unknown) => (v instanceof Date ? v.getTime() : Number(v));

/** Compares whole rows, column by column, between a Postgres sample and D1, without using the converter under test. */
export async function spotCheck(
  source: Source,
  plan: Plan,
  defs: Record<string, TableDef>,
  d1: (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>,
  n = 25,
): Promise<SpotResult[]> {
  if (!source.sample) throw new Error("source has no sample()");
  const ids = await loadIdMaps(source, plan, defs);
  const out: SpotResult[] = [];
  for (const t of plan.tables) {
    const idMap = ids.get(t.name);
    if (!t.keyColumn || !idMap || t.idMode === "generate") {
      out.push({ table: t.name, checked: 0, mismatches: [], skipped: "no stable id to match rows on" });
      continue;
    }
    const wanted = [...new Set([...t.cols.filter((c) => c.pg).map((c) => c.pg!), t.keyColumn])];
    const sample = await source.sample(t.name, wanted, t.keyColumn, n);
    const mismatches: string[] = [];
    const newIds = sample.map((r) => idMap.get(String(r[t.keyColumn!]))!);
    const found = new Map<string, Record<string, unknown>>();
    if (newIds.length) {
      for (const row of await d1(`SELECT * FROM "${t.name}" WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify(newIds)])) found.set(String(row.id), row);
    }
    for (const raw of sample) {
      const id = idMap.get(String(raw[t.keyColumn!]))!;
      const row = found.get(id);
      if (!row) {
        mismatches.push(`${id}: missing in D1`);
        continue;
      }
      for (const cp of t.cols) {
        const spec = cp.col.spec;
        if (!cp.pg || spec.kind === "id") continue;
        const pv = raw[cp.pg];
        const dv = row[spec.name];
        if (pv === null || pv === undefined) {
          if (spec.notNull) continue; // D1 holds the column default
          if (dv !== null) mismatches.push(`${id}.${spec.name}: Postgres null, D1 ${JSON.stringify(dv)}`);
          continue;
        }
        let ok: boolean;
        if (cp.target) {
          const targets = cp.target === "*" ? [...ids.keys()] : [cp.target];
          ok = targets.some((tg) => ids.get(tg)?.get(String(pv)) === dv) || (cp.target === "*" && false) || targets.some((tg) => [...(ids.get(tg)?.values() ?? [])].includes(String(pv)) && dv === String(pv));
        } else if (spec.kind === "json") ok = typeof dv === "string" && sameJson(JSON.parse(dv), typeof pv === "string" ? safeParse(pv) : pv);
        else if (spec.kind === "decimal") ok = typeof dv === "number" && Math.abs(dv - Math.round(Number(pv) * 10 ** (spec.scale ?? 0))) < 1;
        else if (spec.kind === "time" || spec.kind === "timestamp") ok = dv === ms(pv);
        else if (spec.kind === "bool") ok = dv === (pv === true || pv === "t" || pv === 1 ? 1 : 0);
        else if (spec.kind === "int" || spec.kind === "real") ok = Number(dv) === Number(pv);
        else ok = dv === String(pv);
        if (!ok) mismatches.push(`${id}.${spec.name} (${spec.kind}): Postgres ${short(pv)}, D1 ${short(dv)}`);
      }
    }
    out.push({ table: t.name, checked: sample.length, mismatches });
  }
  return out;
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
const short = (v: unknown) => (typeof v === "string" ? JSON.stringify(v.slice(0, 60)) : JSON.stringify(v instanceof Date ? v.toISOString() : v)?.slice(0, 80));
