// Postgres to D1 data import. The source is an interface so the conversion is tested against a real local D1
// with fake rows; `pg-source.ts` is the thin Postgres adapter. Nothing here writes to Postgres.
import type { AnyCol, TableDef } from "@foundry/database/factory";

export type PgColumn = { name: string; type: string };

export interface Source {
  /** Null when the table does not exist in Postgres. */
  columns(table: string): Promise<PgColumn[] | null>;
  /** Internal id (as text) and public id of every row; `publicId` is null when the table has none. */
  ids(table: string, idColumn: string): Promise<{ id: string; publicId: string | null }[]>;
  /** Rows in batches; each row is keyed by Postgres column name. */
  rows(table: string, columns: string[]): AsyncIterable<Record<string, unknown>[]>;
  /** A deterministic pseudo-random sample of whole rows (for the spot check); the key column decides the order. */
  sample?(table: string, columns: string[], keyColumn: string, n: number): Promise<Record<string, unknown>[]>;
  /** Row count and the exact `sum()` text of each named numeric column. */
  aggregates(table: string, sumColumns: string[]): Promise<{ count: number; sums: Record<string, string> }>;
}

type Col = AnyCol;
type IdMode = "public_id" | "text-id" | "generate" | "none";

export type ColPlan = { key: string; col: Col; pg: string | null; target: string | null };
/** `idColumn` holds the value that becomes the D1 id; `keyColumn` is the Postgres key that references point at (usually `id`). */
export type TablePlan = { key: string; name: string; cols: ColPlan[]; idMode: IdMode; idColumn: string | null; keyColumn: string | null; pgColumns: PgColumn[] };

/** Ref columns the factory definitions leave without a target: the base audit columns point at users. */
const REF_TARGET_FALLBACK: Record<string, string> = { created_by: "users", updated_by: "users" };

/** Columns the definitions declare as a plain ref (no `.references`), by `table.column`. */
const REF_TARGETS: Record<string, string> = {
  "meal_size_items.meal_size_id": "meal_sizes",
  "delivery_category_swaps.delivery_id": "deliveries",
  "delivery_extra_tiffins.delivery_id": "deliveries",
  "order_activities.delivery_id": "deliveries",
  "deliveries.merged_into_delivery_id": "deliveries",
  "deliveries.makeup_for_delivery_id": "deliveries",
  "deliveries.complimentary_for_delivery_id": "deliveries",
  "deliveries.holiday_extra_for_delivery_id": "deliveries",
  "meal_rule_conditions.rule_id": "meal_rules",
  "category_swap_pairs.from_category_id": "dish_categories",
  "category_swap_pairs.to_category_id": "dish_categories",
  "category_plans.category_id": "dish_categories",
  "category_plans.plan_id": "plans",
  "menu_items.category_id": "dish_categories",
  "meal_selections.category_id": "dish_categories",
  "custom_meal_pricing.category_id": "dish_categories",
  "menu_side_defaults.category_id": "dish_categories",
  "menu_side_defaults.source_category_id": "dish_categories",
  "menu_day_sides.category_id": "dish_categories",
  "member.user_id": "users",
  "invitation.inviter_id": "users",
  "payment_effects.payment_id": "payments",
};

/** A soft reference whose table depends on another column of the same row. */
const POLYMORPHIC: Record<string, (row: Record<string, unknown>) => string | null> = {
  "discounts.target_id": (row) => ({ delivery: "delivery_frequencies", duration: "duration_packages", meal_size: "meal_sizes", waiver_strategy: "delivery_strategies" })[String(row.kind) as "delivery"] ?? null,
};

/** Tables that exist only in D1 (new in the port): nothing to import, they start empty. */
const D1_ONLY = new Set(["payment_effects", "phone_verification"]);

export type Plan = { tables: TablePlan[]; problems: string[]; missingTables: string[]; droppedColumns: Record<string, string[]> };

const typeOf = (cols: PgColumn[], name: string) => cols.find((c) => c.name === name)?.type ?? "";
const isTextType = (t: string) => /^(text|character varying|character|varchar|uuid)$/.test(t);

export async function buildPlan(source: Source, defs: Record<string, TableDef>): Promise<Plan> {
  const plan: Plan = { tables: [], problems: [], missingTables: [], droppedColumns: {} };
  for (const [key, def] of Object.entries(defs)) {
    if (D1_ONLY.has(def.name)) continue;
    const pgColumns = await source.columns(def.name);
    if (!pgColumns) {
      plan.missingTables.push(def.name);
      continue;
    }
    const pgNames = new Set(pgColumns.map((c) => c.name));
    const cols: ColPlan[] = [];
    let idMode: IdMode = "none";
    let idColumn: string | null = null;
    for (const [colKey, col] of Object.entries(def.columns)) {
      const spec = col.spec;
      if (spec.kind === "alias") continue;
      if (spec.kind === "id") {
        if (pgNames.has("public_id")) [idMode, idColumn] = ["public_id", "public_id"];
        else if (pgNames.has("id") && isTextType(typeOf(pgColumns, "id"))) [idMode, idColumn] = ["text-id", "id"];
        else [idMode, idColumn] = ["generate", pgNames.has("id") ? "id" : null];
        cols.push({ key: colKey, col, pg: idColumn, target: null });
        continue;
      }
      let target: string | null = null;
      if (spec.kind === "ref" || spec.references) {
        target = spec.references?.target()._table ?? REF_TARGETS[`${def.name}.${spec.name}`] ?? REF_TARGET_FALLBACK[spec.name] ?? (POLYMORPHIC[`${def.name}.${spec.name}`] ? "*" : null);
        if (!target) plan.problems.push(`${def.name}.${spec.name}: reference has no target table`);
      }
      const present = pgNames.has(spec.name);
      if (!present && spec.notNull && !spec.hasDefault) plan.problems.push(`${def.name}.${spec.name}: not null, no default, missing in Postgres`);
      cols.push({ key: colKey, col, pg: present ? spec.name : null, target });
    }
    const used = new Set(cols.map((c) => c.pg));
    const dropped = pgColumns.map((c) => c.name).filter((n) => !used.has(n));
    if (dropped.length) plan.droppedColumns[def.name] = dropped;
    plan.tables.push({ key, name: def.name, cols, idMode, idColumn, keyColumn: pgNames.has("id") ? "id" : idColumn, pgColumns });
  }
  plan.tables = fkOrder(plan.tables, defs);
  return plan;
}

/** Parents before children by real foreign keys (`.references`), so a load needs no deferred constraints between tables. */
function fkOrder(tables: TablePlan[], defs: Record<string, TableDef>): TablePlan[] {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const deps = new Map<string, Set<string>>();
  for (const t of tables) {
    const set = new Set<string>();
    for (const col of Object.values(defs[t.key]!.columns) as Col[]) {
      const target = col.spec.references?.target()._table;
      if (target && target !== t.name && byName.has(target)) set.add(target);
    }
    deps.set(t.name, set);
  }
  const out: TablePlan[] = [];
  const done = new Set<string>();
  while (out.length < tables.length) {
    const ready = tables.filter((t) => !done.has(t.name) && [...deps.get(t.name)!].every((d) => done.has(d)));
    if (!ready.length) throw new Error(`foreign key cycle between tables: ${tables.filter((t) => !done.has(t.name)).map((t) => t.name).join(", ")}`);
    for (const t of ready) {
      out.push(t);
      done.add(t.name);
    }
  }
  return out;
}

/** Rows of a self-referencing table, each after the rows it points at (a row pointing at itself is fine). */
export function parentsFirst(rows: SqlValue[][], idIdx: number, refIdx: number[]): SqlValue[][] {
  const ids = new Set(rows.map((r) => r[idIdx]));
  const emitted = new Set<SqlValue>();
  const out: SqlValue[][] = [];
  let pending = rows;
  while (pending.length) {
    const next: SqlValue[][] = [];
    for (const r of pending) {
      const ok = refIdx.every((i) => r[i] === null || r[i] === r[idIdx] || !ids.has(r[i]!) || emitted.has(r[i]!));
      if (ok) out.push(r);
      else next.push(r);
    }
    for (const r of out) emitted.add(r[idIdx]!);
    if (next.length === pending.length) return [...out, ...next];
    pending = next;
  }
  return out;
}

/** "12.50" at scale 2 becomes 1250, on the digits (never floats), half away from zero; as foundry's decimalToInt. */
export function decimalToInt(value: string, scale: number): number {
  const s = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`not a decimal: "${value}"`);
  const neg = s.startsWith("-");
  const [whole, frac = ""] = (neg ? s.slice(1) : s).split(".");
  const padded = frac.padEnd(scale + 1, "0");
  let n = Number(whole + padded.slice(0, scale));
  if (padded.charCodeAt(scale) >= 53) n += 1;
  if (!Number.isSafeInteger(n)) throw new Error(`decimal out of range: "${value}"`);
  return neg ? -n : n;
}

export type IdMaps = Map<string, Map<string, string>>;
export type Report = { rows: Record<string, number>; orphans: Record<string, number>; problems: string[]; jsonIds?: Record<string, number> };
export type SqlValue = string | number | null;

function toMs(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number" || typeof v === "bigint" || /^-?\d+$/.test(String(v))) return Number(v);
  const ms = Date.parse(String(v));
  if (Number.isNaN(ms)) throw new Error(`not a time: ${String(v)}`);
  return ms;
}

const flatIds = new WeakMap<IdMaps, Map<string, string>>();
/** Internal ids are Snowflakes (16+ digits) and unique across tables, so one flat map serves JSON that names rows of any table. */
function flatIdMap(ids: IdMaps): Map<string, string> {
  let flat = flatIds.get(ids);
  if (!flat) {
    flat = new Map();
    for (const map of ids.values()) for (const [internal, id] of map) if (/^\d{16,19}$/.test(internal)) flat.set(internal, id);
    flatIds.set(ids, flat);
  }
  return flat;
}

/** JSON written by the app holds internal ids as quoted digit strings (planId, awardedUserIds, ...); point them at the new ids. */
export function rewriteJsonIds(text: string, ids: IdMaps, onHit?: () => void): string {
  const flat = flatIdMap(ids);
  return text.replace(/"(\d{16,19})"/g, (whole, digits: string) => {
    const id = flat.get(digits);
    if (id === undefined) return whole;
    onHit?.();
    return JSON.stringify(id);
  });
}

const newIds = new WeakMap<Map<string, string>, Set<string>>();
/** An internal id maps to its new id; a value that already is one of the target's new ids (Postgres stored the public id) stays. */
function resolveRef(ids: IdMaps, target: string, v: string): string | undefined {
  const map = ids.get(target);
  if (!map) return undefined;
  const hit = map.get(v);
  if (hit !== undefined) return hit;
  let set = newIds.get(map);
  if (!set) newIds.set(map, (set = new Set(map.values())));
  return set.has(v) ? v : undefined;
}

/** Better Auth only accepts a password account whose `account_id` is the user's id, and the export rewrites every user id: carry the new id over. */
export function credentialAccountIds(columns: string[], rows: SqlValue[][]): void {
  const [acct, user, provider] = ["account_id", "user_id", "provider_id"].map((c) => columns.indexOf(c));
  if (acct < 0 || user < 0 || provider < 0) throw new Error("account export lacks account_id, user_id or provider_id");
  for (const r of rows) if (r[provider] === "credential") r[acct] = r[user]!;
}

export function convertValue(cp: ColPlan, raw: unknown, pgType: string, ids: IdMaps, report: Report, where: string, target: string | null = cp.target): SqlValue {
  const spec = cp.col.spec;
  let v = raw;
  if (v === null || v === undefined) {
    // A column Postgres lacks, or a not null one it left empty, takes the definition's default; a nullable null stays null.
    if (cp.pg === null || spec.notNull) v = spec.defaultFn ? spec.defaultFn() : spec.default;
    if (v === null || v === undefined) {
      if (spec.notNull) report.problems.push(`${where}: null in a not null column`);
      return null;
    }
  }
  if (cp.target) {
    const mapped = target ? resolveRef(ids, target, String(v)) : undefined;
    if (mapped !== undefined) return mapped;
    report.orphans[where] = (report.orphans[where] ?? 0) + 1;
    if (spec.notNull) report.problems.push(`${where}: no ${target ?? "?"} row for id ${String(v)}`);
    return null;
  }
  switch (spec.kind) {
    case "string":
    case "text":
      if (v instanceof Date) {
        report.problems.push(`${where}: a Date reached a ${spec.kind} column (read the Postgres column as text)`);
        return null;
      }
      return typeof v === "string" ? v : String(v);
    case "int": {
      const n = Number(v);
      if (!Number.isSafeInteger(n)) report.problems.push(`${where}: ${String(v)} is not a safe integer`);
      return n;
    }
    case "bool":
      return v === true || v === "t" || v === "true" || v === 1 ? 1 : 0;
    case "time":
    case "timestamp":
      return toMs(v);
    case "json":
      return rewriteJsonIds(typeof v === "string" && isTextType(pgType) ? v : JSON.stringify(v), ids, () => {
        (report.jsonIds ??= {})[where] = (report.jsonIds[where] ?? 0) + 1;
      });
    case "decimal":
      return decimalToInt(String(v), spec.scale ?? 0);
    case "real":
      return Number(v);
    default:
      return typeof v === "string" || typeof v === "number" ? v : String(v);
  }
}

export function sqlLiteral(v: SqlValue): string {
  if (v === null) return "NULL";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`not finite: ${v}`);
    return String(v);
  }
  if (v.includes("\0")) throw new Error("NUL byte in text");
  return `'${v.replaceAll("'", "''")}'`;
}

const MAX_STATEMENT_BYTES = 60_000;
const MAX_ROWS_PER_STATEMENT = 100;

const CHUNK_CHARS = 20_000;

/** One row too big for a statement (a campaign's HTML): insert it with its long text empty, then append the text in pieces. */
function oversizedRow(table: string, columns: string[], row: SqlValue[], idAt: number): string[] {
  const id = row[idAt];
  if (idAt < 0 || typeof id !== "string") throw new Error(`${table}: a row is over the statement limit and has no text id to append to`);
  const long = new Set<number>();
  const slim = row.map((v, i) => {
    if (typeof v === "string" && v.length > CHUNK_CHARS) {
      long.add(i);
      return "";
    }
    return v;
  });
  const out = insertStatements(table, columns, [slim]);
  for (const i of long) {
    const text = row[i] as string;
    for (let at = 0; at < text.length; ) {
      let end = Math.min(at + CHUNK_CHARS, text.length);
      const last = text.charCodeAt(end - 1);
      if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
      out.push(`UPDATE "${table}" SET "${columns[i]}" = "${columns[i]}" || ${sqlLiteral(text.slice(at, end))} WHERE "id" = ${sqlLiteral(id)};`);
      at = end;
    }
  }
  return out;
}

/** Multi-row INSERT statements, each under D1's statement size limit. */
export function insertStatements(table: string, columns: string[], rows: SqlValue[][]): string[] {
  const head = `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES `;
  const out: string[] = [];
  let buf: string[] = [];
  let size = head.length;
  const flush = () => {
    if (buf.length) out.push(`${head}${buf.join(",\n")};`);
    buf = [];
    size = head.length;
  };
  const idAt = columns.indexOf("id");
  for (const row of rows) {
    const tuple = `(${row.map(sqlLiteral).join(", ")})`;
    if (tuple.length > MAX_STATEMENT_BYTES) {
      flush();
      out.push(...oversizedRow(table, columns, row, idAt));
      continue;
    }
    if (buf.length && (buf.length >= MAX_ROWS_PER_STATEMENT || size + tuple.length > MAX_STATEMENT_BYTES)) flush();
    buf.push(tuple);
    size += tuple.length + 2;
  }
  flush();
  return out;
}

export type Manifest = Record<string, { rows: number; sums: Record<string, number> }>;
export type Sink = (table: string, statements: string[]) => Promise<void>;

/** Loads every id mapping first, so references resolve in any order (cycles and self references included). */
export async function loadIdMaps(source: Source, plan: Plan, defs: Record<string, TableDef>): Promise<IdMaps> {
  const maps: IdMaps = new Map();
  for (const t of plan.tables) {
    if (t.idMode === "none" || !t.keyColumn) continue;
    const idCol = defs[t.key]!.columns.id;
    const map = new Map<string, string>();
    for (const r of await source.ids(t.name, t.keyColumn)) {
      if (t.idMode === "text-id") map.set(r.id, r.id);
      else if (t.idMode === "public_id") {
        if (!r.publicId) throw new Error(`${t.name}: row ${r.id} has no public_id`);
        map.set(r.id, r.publicId);
      } else map.set(r.id, idCol!.spec.defaultFn!() as string);
    }
    maps.set(t.name, map);
  }
  return maps;
}

export async function exportAll(source: Source, defs: Record<string, TableDef>, sink: Sink): Promise<{ plan: Plan; report: Report; manifest: Manifest }> {
  const plan = await buildPlan(source, defs);
  const report: Report = { rows: {}, orphans: {}, problems: [...plan.problems] };
  const manifest: Manifest = {};
  if (plan.problems.length) return { plan, report, manifest };
  const ids = await loadIdMaps(source, plan, defs);
  for (const t of plan.tables) {
    const pgCols = t.cols.filter((c) => c.pg).map((c) => c.pg!);
    const wanted = [...new Set([...pgCols, ...(t.idColumn ? [t.idColumn] : []), ...(t.keyColumn ? [t.keyColumn] : [])])];
    const outCols = t.cols.map((c) => c.col.spec.name);
    const idMap = ids.get(t.name);
    const sumCols = t.cols.filter((c) => c.col.spec.kind === "decimal" && c.pg).map((c) => c.col.spec.name);
    const sums: Record<string, number> = Object.fromEntries(sumCols.map((n) => [n, 0]));
    let count = 0;
    const held: SqlValue[][] = [];
    const selfRefIdx = t.cols.flatMap((c, i) => (c.target === t.name ? [i] : []));
    for await (const batch of source.rows(t.name, wanted)) {
      const rows: SqlValue[][] = batch.map((raw) => {
        count += 1;
        return t.cols.map((cp) => {
          const where = `${t.name}.${cp.col.spec.name}`;
          if (cp.col.spec.kind === "id") {
            // Natural-key tables (no id column in Postgres) get a fresh id; nothing references them.
            if (!t.keyColumn) return cp.col.spec.defaultFn!() as string;
            const internal = String(raw[t.keyColumn] ?? "");
            const id = idMap?.get(internal);
            if (!id) {
              report.problems.push(`${where}: no id for row ${internal}`);
              return null;
            }
            return id;
          }
          const v = cp.pg ? raw[cp.pg] : undefined;
          const target = cp.target === "*" ? (POLYMORPHIC[`${t.name}.${cp.col.spec.name}`]?.(raw) ?? null) : cp.target;
          const out = target === null && cp.target === "*" ? (v === null || v === undefined ? null : (report.problems.push(`${where}: value with no target kind`), null)) : convertValue(cp, v, typeOf(t.pgColumns, cp.pg ?? ""), ids, report, where, target);
          if (cp.col.spec.kind === "decimal" && typeof out === "number") sums[cp.col.spec.name]! += out;
          return out;
        });
      });
      if (t.name === "account") credentialAccountIds(outCols, rows);
      if (selfRefIdx.length) held.push(...rows);
      else if (rows.length) await sink(t.name, insertStatements(t.name, outCols, rows));
    }
    if (selfRefIdx.length && held.length) await sink(t.name, insertStatements(t.name, outCols, parentsFirst(held, outCols.indexOf("id"), selfRefIdx)));
    report.rows[t.name] = count;
    manifest[t.name] = { rows: count, sums };
  }
  return { plan, report, manifest };
}

/** Source-side truth for the parity check: row count and decimal sums read by Postgres itself, as scaled integers. */
export async function sourceTotals(source: Source, plan: Plan): Promise<Manifest> {
  const out: Manifest = {};
  for (const t of plan.tables) {
    const decimals = t.cols.filter((c) => c.col.spec.kind === "decimal" && c.pg);
    const agg = await source.aggregates(t.name, decimals.map((c) => c.pg!));
    out[t.name] = {
      rows: agg.count,
      sums: Object.fromEntries(decimals.map((c) => [c.col.spec.name, decimalToInt(agg.sums[c.pg!] ?? "0", c.col.spec.scale ?? 0)])),
    };
  }
  return out;
}

export type ParityDiff = { table: string; what: string; source: number; d1: number };

/** Compares what Postgres says to what landed in D1 (`d1Totals`: count(*) and sum(col) per table). */
export function compareTotals(source: Manifest, d1: Manifest): ParityDiff[] {
  const diffs: ParityDiff[] = [];
  for (const [table, s] of Object.entries(source)) {
    const d = d1[table];
    if (!d) {
      diffs.push({ table, what: "table", source: s.rows, d1: 0 });
      continue;
    }
    if (s.rows !== d.rows) diffs.push({ table, what: "rows", source: s.rows, d1: d.rows });
    for (const [col, sum] of Object.entries(s.sums)) if (sum !== (d.sums[col] ?? 0)) diffs.push({ table, what: `sum(${col})`, source: sum, d1: d.sums[col] ?? 0 });
  }
  return diffs;
}

/** count(*) and sum() of each decimal column as D1 holds them; `query` runs one read-only statement. */
export async function d1Totals(query: (sql: string) => Promise<Record<string, number | null>[]>, plan: Plan): Promise<Manifest> {
  const out: Manifest = {};
  for (const t of plan.tables) {
    const decimals = t.cols.filter((c) => c.col.spec.kind === "decimal" && c.pg).map((c) => c.col.spec.name);
    const sums = decimals.map((n) => `coalesce(sum("${n}"), 0) AS "${n}"`);
    const [row] = await query(`SELECT count(*) AS n${sums.length ? ", " + sums.join(", ") : ""} FROM "${t.name}"`);
    out[t.name] = { rows: Number(row?.n ?? 0), sums: Object.fromEntries(decimals.map((n) => [n, Number(row?.[n] ?? 0)])) };
  }
  return out;
}
