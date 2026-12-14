// One-off codemod: db/schema (pg-core) -> db/d1/schema (@foundry/database/factory). Prints what it could not convert.
// Plain text scanning (balanced brackets, strings and template literals), no TypeScript API, so it runs with node alone.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const IN = "db/schema";
const OUT = "db/d1/schema";
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith(".ts") && f !== "shared.ts") rmSync(`${OUT}/${f}`);
const todo: string[] = [];

// ---------- scanning helpers
const OPEN = "([{";
const CLOSE = ")]}";

/** Index of the char that closes the bracket at `i`, skipping strings, template literals and comments. */
function close(s: string, i: number): number {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const ch = s[j];
    if (ch === '"' || ch === "'") {
      for (j++; s[j] !== ch; j++) if (s[j] === "\\") j++;
    } else if (ch === "`") {
      for (j++; s[j] !== "`"; j++) {
        if (s[j] === "\\") j++;
        else if (s[j] === "$" && s[j + 1] === "{") j = close(s, j + 1);
      }
    } else if (ch === "/" && s[j + 1] === "/") {
      while (j < s.length && s[j] !== "\n") j++;
    } else if (ch === "/" && s[j + 1] === "*") {
      j = s.indexOf("*/", j + 2) + 1;
    } else if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) {
      depth--;
      if (depth === 0) return j;
    }
  }
  throw new Error("unbalanced");
}

/** Split `s` at top-level `sep` characters (not inside brackets, strings or comments). */
function split(s: string, sep: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let j = 0; j < s.length; j++) {
    const ch = s[j];
    if (ch === '"' || ch === "'" || ch === "`" || OPEN.includes(ch)) {
      if (OPEN.includes(ch)) j = close(s, j);
      else if (ch === "`") {
        for (j++; s[j] !== "`"; j++) {
          if (s[j] === "\\") j++;
          else if (s[j] === "$" && s[j + 1] === "{") j = close(s, j + 1);
        }
      } else for (j++; s[j] !== ch; j++) if (s[j] === "\\") j++;
    } else if (ch === "/" && s[j + 1] === "/") {
      while (j < s.length && s[j] !== "\n") j++;
    } else if (ch === "/" && s[j + 1] === "*") {
      j = s.indexOf("*/", j + 2) + 1;
    } else if (ch === "<" && /[\w$]/.test(s[j - 1] ?? "")) {
      // a generic argument list: its commas are not separators
      let d = 0;
      for (; j < s.length; j++) {
        if (s[j] === "<") d++;
        else if (s[j] === ">" && s[j - 1] !== "=") {
          d--;
          if (d === 0) break;
        }
      }
    } else if (ch === sep) {
      parts.push(s.slice(start, j));
      start = j + 1;
    }
  }
  parts.push(s.slice(start));
  return parts;
}

const stripComments = (s: string) => s.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");

type Call = { name: string; generic: string; args: string };
/** Split `a("x").b<T>(y).c()` into its calls. */
function chain(expr: string): Call[] {
  const calls: Call[] = [];
  let i = 0;
  const e = expr.trim();
  while (i < e.length) {
    if (e[i] === ".") i++;
    const m = /^([A-Za-z_$][\w$]*)/.exec(e.slice(i));
    if (!m) break;
    i += m[1].length;
    let generic = "";
    if (e[i] === "<") {
      let d = 0;
      let j = i;
      for (; j < e.length; j++) {
        if (e[j] === "<") d++;
        else if (e[j] === ">" && e[j - 1] !== "=") {
          d--;
          if (d === 0) break;
        }
      }
      generic = e.slice(i, j + 1);
      i = j + 1;
    }
    if (e[i] !== "(") {
      calls.push({ name: m[1], generic, args: "" });
      break;
    }
    const end = close(e, i);
    calls.push({ name: m[1], generic, args: e.slice(i + 1, end) });
    i = end + 1;
  }
  return calls;
}

// ---------- pass 1: read every schema file, collect table and enum names
type TableSrc = { file: string; ident: string; table: string; body: string; extras: string | null };
const files = readdirSync(IN).filter((f) => f.endsWith(".ts"));
const src: Record<string, string> = Object.fromEntries(files.map((f) => [f, readFileSync(`${IN}/${f}`, "utf8")]));
const tables: TableSrc[] = [];
const enums = new Map<string, { sqlName: string; values: string }>();

for (const f of files) {
  const s = src[f];
  for (const m of s.matchAll(/export const (\w+)\s*=\s*pgEnum\(/g)) {
    const open = m.index! + m[0].length - 1;
    const [name, values] = split(s.slice(open + 1, close(s, open)), ",");
    enums.set(m[1], { sqlName: name.trim(), values: values.trim() });
  }
  for (const m of s.matchAll(/export const (\w+)\s*=\s*pgTable\(/g)) {
    const open = m.index! + m[0].length - 1;
    const args = split(s.slice(open + 1, close(s, open)), ",");
    const obj = args[1].trim();
    tables.push({
      file: f,
      ident: m[1],
      table: JSON.parse(args[0].trim().replace(/'/g, '"')),
      body: obj.slice(1, -1),
      extras: args[2]?.trim() || null,
    });
  }
}
const tableIdents = new Set(tables.map((t) => t.ident));
// Tables built by shared factories: hand written in ./shared (db/d1/schema/shared.ts).
const sharedIdents = new Set([
  "deliveryZones", "deliveryTypes", "deliveryZoneTypes", "deliveryChargeConfigs", "deliveryStrategyGroups",
  "deliveryStrategyConnections", "deliveryStrategies", "addressTags", "customerAddresses", "walletLedger",
  "eventPayout", "coinRate", "fileSystem", "filesAccessPath", "filesSecuredAccessKey", "discounts", "shortLinks", "reviewNudges",
]);

// ---------- pass 2: convert a table
const defName = (ident: string) => `${ident}Def`;
const rewriteRefs = (expr: string) =>
  expr.replace(/\(\):\s*AnyPgColumn\s*=>/g, "() =>").replace(/\b(\w+)\.(id|\w+)\b/g, (m, t: string, col: string) =>
    tableIdents.has(t) || sharedIdents.has(t) ? `${defName(t)}.columns.${col}` : m,
  );

function convertTable(t: TableSrc): string {
  const note = (why: string) => todo.push(`${t.file} ${t.table}: ${why}`);
  const extrasOut: string[] = [];
  const uniqueCols: [string, string][] = [];
  const indexed = new Set<string>();

  // extras first: which columns are indexed (text columns that are become string columns)
  let extrasSrc = "";
  if (t.extras) {
    const arrow = t.extras.replace(/^\(\s*(\w+)\s*\)\s*=>\s*/, "").trim();
    const items = split(arrow.replace(/^\[/, "").replace(/\]$/, ""), ",").map((x) => x.trim()).filter(Boolean);
    for (const item of items) {
      let it = stripComments(item).trim();
      if (/^check\(/.test(it)) {
        const open = it.indexOf("(");
        const [nm, ...rest] = split(it.slice(open + 1, close(it, open)), ",");
        it = `check(${nm}, (t) => ${rest.join(",").trim().replace(/\bcardinality\(/g, "json_array_length(")})`;
      } else {
        it = it.replace(/^uniqueIndex\(/, "unique(");
        const onAt = it.indexOf(".on(");
        if (onAt >= 0) {
          const onOpen = onAt + 3;
          const onEnd = close(it, onOpen);
          const notDistinct = it.includes(".nullsNotDistinct()");
          const args = split(it.slice(onOpen + 1, onEnd), ",").map((a) => a.trim()).filter(Boolean).map((a) => {
            if (notDistinct && /^t\.\w+$/.test(a)) return `(t) => sql\`case when \${${a}} is null then '' else \${${a}} end\``;
            if (a.startsWith("sql`")) return `(t) => ${a}`;
            for (const k of a.matchAll(/t\.(\w+)/g)) indexed.add(k[1]);
            return a;
          });
          it = `${it.slice(0, onOpen + 1)}${args.join(", ")}${it.slice(onEnd)}`;
          if (notDistinct) note("nullsNotDistinct became case-when-null expressions: review null handling for non-text columns");
        }
        it = it.replace(/\.op\("[\w]+"\)/g, "");
        it = it.replace(/coalesce\(([^,()]+),\s*'([^']*)'\)/g, "case when $1 is null then '$2' else $1 end"); // drizzle-kit splits index expressions on commas
        it = it.replace(/\bcardinality\(/g, "json_array_length(");
        if (/\.desc\(\)|\.asc\(\)/.test(it)) note(`index order dropped: ${it.slice(0, 70)}`);
        it = it.replace(/\.(desc|asc)\(\)/g, "").replace(/\.nullsNotDistinct\(\)/g, "");
        it = it.replace(/\.where\(/, ".where((t) => ").replace(/(\.where\(\(t\) => [^]*)$/, (x) => x);
      }
      extrasOut.push(it);
    }
  }

  const props = split(stripComments(t.body), ",").map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  const prefix = t.table.replace(/_/g, "").slice(0, 3);
  const pkKeys: string[] = [];
  for (const p of props) {
    const k = p.split(":")[0].trim();
    if (!p.startsWith("...") && /\.unique\(\)/.test(p)) indexed.add(k);
    if (!p.startsWith("...") && k !== "id" && /\.primaryKey\(\)/.test(p)) {
      pkKeys.push(k);
      indexed.add(k);
    }
  }
  for (const p of props) {
    if (p.startsWith("...")) {
      const sp = p.slice(3).replace(/^updatableColumns\(/, "c.updatable(").replace(/^baseColumns\(/, "c.base(");
      out.push(`${sp.startsWith("c.") ? "..." : "..."}${rewriteRefs(sp)}`);
      if (/c\.(updatable|base)\(/.test(sp)) out.push(`publicId: c.alias("public_id", "id")`);
      continue;
    }
    const colon = p.indexOf(":");
    const key = p.slice(0, colon).trim();
    if (key === "appId") continue; // single-app constant, dropped
    if (key === "publicId") {
      if (!out.some((o) => o.startsWith("publicId:"))) out.push(`publicId: c.alias("public_id", "id")`);
      continue;
    }
    if (key === "id" && /nextIdText|primaryKey/.test(p)) {
      out.push(`id: c.id("${prefix}")`);
      continue;
    }
    const calls = chain(p.slice(colon + 1));
    const head = calls[0];
    if (!head) {
      note(`cannot read ${key}`);
      out.push(`${key}: ${p.slice(colon + 1).trim()} /* TODO */`);
      continue;
    }
    const argv = split(head.args, ",").map((a) => a.trim());
    const colName = argv[0] ?? '""';
    const rest = calls.slice(1);
    const isArray = rest.some((r) => r.name === "array");
    let base: string;
    let tail = "";
    const mode = /mode:\s*"(\w+)"/.exec(argv[1] ?? "")?.[1];
    const scale = /scale:\s*(\d+)/.exec(argv[1] ?? "")?.[1] ?? "0";
    const enumDef = enums.get(head.name);
    const asString = indexed.has(key);
    switch (head.name) {
      case "text":
        base = isArray ? `c.json<string[]>(${colName})` : asString ? `c.string(${colName}, 255)` : `c.text(${colName})`;
        break;
      case "varchar":
        base = `c.string(${colName}, ${/length:\s*(\d+)/.exec(argv[1] ?? "")?.[1] ?? 255})`;
        break;
      case "integer":
      case "smallint":
        base = isArray ? `c.json<number[]>(${colName})` : `c.int(${colName})`;
        break;
      case "bigint":
        base = isArray ? `c.json<string[]>(${colName})` : mode === "bigint" ? `c.ref(${colName})` : `c.time(${colName})`;
        break;
      case "bigserial":
        base = `c.id("${t.table.split("_").map((w) => w[0]).join("").slice(0, 3).padEnd(3, "x")}")`;
        note(`bigserial ${key}: now a text id, order by created_at instead of id`);
        break;
      case "boolean":
        base = `c.bool(${colName})`;
        break;
      case "timestamp":
        base = `c.timestamp(${colName})`;
        break;
      case "date":
        base = `c.string(${colName}, 10)`;
        break;
      case "numeric":
        base = `c.decimal(${colName}, ${scale})`;
        break;
      case "doublePrecision":
        base = `c.decimal(${colName}, 6)`;
        note(`${key}: doublePrecision became a decimal string, callers expect a number`);
        break;
      case "jsonb":
      case "json":
        base = `c.json${rest.find((r) => r.name === "$type")?.generic ?? ""}(${colName})`;
        break;
      default:
        if (enumDef) {
          base = `c.string(${colName}, 64)`;
          tail += `.$type<(typeof ${head.name}.enumValues)[number]>()`;
          extrasOut.push(`check("${t.table}_${key}_enum", (t) => oneOf(t.${key}, ${head.name}.enumValues))`);
        } else {
          base = `${head.name}(${head.args}) /* TODO */`;
          note(`unknown builder ${head.name} on ${key}`);
        }
    }
    for (const r of rest) {
      switch (r.name) {
        case "array":
          break;
        case "notNull":
          tail += ".notNull()";
          break;
        case "primaryKey":
          extrasOut.push(`unique("${t.table}_${key}_pk").on(t.${key})`);
          break;
        case "unique":
          uniqueCols.push([key, colName]);
          break;
        case "default": {
          if (/sql`/.test(r.args)) {
            if (/'\{\}'::\w+\[\]/.test(r.args)) break; // empty array: json default below
            note(`${key}: default ${r.args.slice(0, 60)}`);
            break;
          }
          const num = /^"?(-?\d+(?:\.\d+)?)"?$/.exec(r.args.trim());
          tail += head.name === "numeric" && num ? `.default("${Number(num[1]).toFixed(Number(scale))}")` : `.default(${r.args})`;
          break;
        }
        case "defaultNow":
          tail += ".$defaultFn(() => new Date())";
          break;
        case "$defaultFn":
          tail += `.$defaultFn(${r.args})`;
          break;
        case "$onUpdate":
        case "$onUpdateFn":
          tail += `.$onUpdateFn(${r.args})`;
          break;
        case "$type":
          if (head.name === "jsonb" || head.name === "json") break;
          tail += `.$type${r.generic}()`;
          break;
        case "references": {
          const refs = rewriteRefs(r.args);
          tail += `.references(${refs.replace(`() => ${defName(t.ident)}.`, `(): AnyCol => ${defName(t.ident)}.`)})`;
          break;
        }
          break;
        default:
          note(`${key}: .${r.name}() not converted`);
      }
    }
    if (isArray && rest.some((r) => r.name === "notNull") && !tail.includes(".default(")) tail += ".default([])";
    if (isArray && rest.some((r) => r.name === "default") && /sql`/.test(rest.find((r) => r.name === "default")!.args) && !tail.includes(".default(")) tail += ".default([])";
    out.push(`${key}: ${base}${tail}`);
  }
  if (pkKeys.length && !out.some((o) => o.startsWith("id:"))) out.unshift(`id: c.id("${prefix}")`);
  for (const [key, col] of uniqueCols) extrasOut.push(`unique("${t.table}_${key}_uq").on(t.${key})`);
  // the unique() helper above takes the key; re-point `t.` to columns by key
  const extrasBlock = extrasOut.length ? `,\n  (t) => [\n    ${extrasOut.join(",\n    ")},\n  ]` : "";
  return `export const ${defName(t.ident)} = defineTable(\n  "${t.table}",\n  {\n    ${out.join(",\n    ")},\n  }${extrasBlock},\n);\n`;
}

// ---------- write one file per source file, keep non-table exports (constants, types, enums) from the original
for (const f of files) {
  const mine = tables.filter((t) => t.file === f);
  if (!mine.length) continue;
  const head = `import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";\nimport { sql } from "drizzle-orm";\n`;
  const imports = new Map<string, Set<string>>();
  const addImport = (name: string, from: string) => (imports.get(from) ?? imports.set(from, new Set()).get(from)!).add(name);
  const parts = mine.map((t) => convertTable(t));
  const all = parts.join("\n");
  for (const m of all.matchAll(/\b(\w+)Def\.columns/g)) {
    const owner = tables.find((t) => t.ident === m[1]);
    if (owner && owner.file !== f) addImport(defName(owner.ident), `./${owner.file.replace(/\.ts$/, "")}`);
    else if (!owner && sharedIdents.has(m[1])) addImport(defName(m[1]), "./shared");
  }
  for (const m of all.matchAll(/\b([a-z]\w*)\.enumValues/g)) {
    const en = [...enums.keys()].find((k) => k === m[1]);
    if (!en) continue;
    const ef = files.find((x) => new RegExp(`export const ${en}\\s*=\\s*pgEnum`).test(src[x]));
    if (ef) addImport(en, `./${ef.replace(/\.ts$/, "")}`);
  }
  const decls: Record<string, string> = {};
  {
    const text = src[f];
    for (const m of text.matchAll(/^(?:export\s+)?(?:type|interface|const)\s+(\w+)/gm)) {
      const name = m[1];
      if (tableIdents.has(name) || enums.has(name) || sharedIdents.has(name)) continue;
      const rest = text.slice(m.index!);
      if (/^(?:export\s+)?const\s+\w+\s*=\s*(?:pgTable|pgEnum|make)/.test(rest)) continue;
      const stmt = m[0].includes("interface") ? rest.slice(0, close(rest, rest.indexOf("{")) + 1) : split(rest, ";")[0];
      decls[name] = `${stmt.replace(/^export\s+/, "export ")};`;
    }
  }
  const enumText = [...enums.entries()]
    .filter(([k]) => new RegExp(`export const ${k}\\s*=\\s*pgEnum`).test(src[f]))
    .map(([, v]) => v.values)
    .join(" ");
  const body = `${all} ${enumText}`;
  const picked = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    const hay = `${body} ${[...picked].map((n) => decls[n]).join(" ")}`;
    for (const n of Object.keys(decls)) {
      if (!picked.has(n) && new RegExp(`\\b${n}\\b`).test(hay) && !/\\bpgTable\\b|pg-core/.test(decls[n])) {
        picked.add(n);
        grew = true;
      }
    }
  }
  const localDecls = [...picked].map((n) => [n, decls[n]] as const);
  const kept: string[] = [];
  for (const im of src[f].matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*"([^"]+)";?/g)) {
    const from = im[3];
    if (/^drizzle-orm|^@foundry\/database$|^@relay\/engine|\/(schema|db)$/.test(from) && !from.startsWith(".")) continue;
    const names = im[2].split(",").map((n) => n.trim()).filter(Boolean).filter((n) => {
      const local = n.split(/\s+as\s+/).pop()!;
      return new RegExp(`\\b${local}\\b`).test(body) && !tableIdents.has(local) && !sharedIdents.has(local) && !enums.has(local);
    });
    if (!names.length) continue;
    const path = from.startsWith("./") ? `../../schema/${from.slice(2)}` : from.startsWith("../") ? `../../${from}` : from;
    kept.push(`import ${im[1] ?? ""}{ ${names.join(", ")} } from "${path}";`);
  }
  writeFileSync(`${OUT}/${f}`, `${head}${kept.join("\n")}\n${[...imports].filter(([from]) => from !== `./${f.replace(/\.ts$/, "")}`).map(([from, names]) => `import { ${[...names].join(", ")} } from "${from}";`).join("\n")}\n\n${localDecls.map(([, d]) => d).join("\n")}\n\n${all}`);
}

// enums become plain value lists, so `.enumValues` keeps working
for (const f of files) {
  const mine = [...enums.entries()].filter(([k]) => new RegExp(`export const ${k}\\s*=\\s*pgEnum`).test(src[f]));
  if (!mine.length) continue;
  const p = `${OUT}/${f}`;
  let existing = "";
  try {
    existing = readFileSync(p, "utf8");
  } catch {
    /* file only has enums */
  }
  const lines = mine.map(([k, v]) => `export const ${k} = { enumValues: ${v.values}${v.values.startsWith("[") && !v.values.includes("...") ? " as const" : ""} };`).join("\n");
  writeFileSync(p, existing ? `${existing}\n${lines}\n` : `${lines}\n`);
}

// the single build point
const sharedDefs = [...sharedIdents];
const barrel = `import { buildTables } from "@foundry/database/factory";\n${tables
  .map((t) => `import { ${defName(t.ident)} } from "./${t.file.replace(/\.ts$/, "")}";`)
  .join("\n")}\nimport { ${sharedDefs.map(defName).join(", ")} } from "./shared";\n\n// drizzle-kit only sees top-level exports, so this stays one destructured call.\nexport const {\n  ${[...tables.map((t) => t.ident), ...sharedDefs].join(",\n  ")},\n} = buildTables(\n  { ${[...tables.map((t) => t.ident), ...sharedDefs].map((n) => `${n}: ${defName(n)}`).join(", ")} },\n  "sqlite",\n);\n`;
writeFileSync(`${OUT}/index.ts`, barrel);
console.log(`${tables.length} tables, ${enums.size} enums`);
console.log(todo.length ? todo.join("\n") : "clean");
