import type { TableDef } from "@foundry/database/factory";
import { loadIdMaps, type Plan, type Source } from "./core";

export type SpotResult = { table: string; checked: number; mismatches: string[]; skipped?: string };

/** Equal as JSON, except a Postgres string that is an internal id may stand as its new id in D1. */
function sameJsonMapped(pg: unknown, d1: unknown, flat: Map<string, string>): boolean {
  if (typeof pg === "string") return pg === d1 || (typeof d1 === "string" && flat.get(pg) === d1);
  if (Array.isArray(pg)) return Array.isArray(d1) && pg.length === d1.length && pg.every((x, i) => sameJsonMapped(x, d1[i], flat));
  if (pg && typeof pg === "object") {
    if (!d1 || typeof d1 !== "object" || Array.isArray(d1)) return false;
    const a = pg as Record<string, unknown>;
    const b = d1 as Record<string, unknown>;
    const mapKey = (k: string) => flat.get(k) ?? k;
    const bk = Object.keys(b).sort();
    const ak = Object.keys(a).map(mapKey).sort();
    return bk.length === ak.length && bk.every((k, i) => k === ak[i]) && Object.keys(a).every((k) => sameJsonMapped(a[k], b[mapKey(k)], flat));
  }
  return pg === d1;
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
  const flat = new Map<string, string>();
  for (const map of ids.values()) for (const [internal, id] of map) if (/^\d{16,19}$/.test(internal)) flat.set(internal, id);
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
        } else if (spec.kind === "json") ok = typeof dv === "string" && sameJsonMapped(typeof pv === "string" ? safeParse(pv) : pv, JSON.parse(dv), flat);
        else if (spec.kind === "decimal") ok = typeof dv === "number" && Math.abs(dv - Math.round(Number(pv) * 10 ** (spec.scale ?? 0))) < 1;
        else if (spec.kind === "time" || spec.kind === "timestamp") ok = dv === ms(pv);
        else if (spec.kind === "bool") ok = dv === (pv === true || pv === "t" || pv === 1 ? 1 : 0);
        else if (spec.kind === "int" || spec.kind === "real") ok = Number(dv) === Number(pv);
        else ok = !(pv instanceof Date) && dv === String(pv);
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
