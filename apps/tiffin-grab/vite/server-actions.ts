import { parseSync, type Plugin } from "vite";

type Statement = {
  type: string;
  start: number;
  directive?: string;
  exportKind?: string;
  declaration?: { type: string; declare?: boolean; async?: boolean; id?: { name: string } | null } | null;
};

/**
 * Next's `"use server"` modules, turned into TanStack server functions at build time, so the action files and the
 * client components that call them stay exactly as Next has them. Each export becomes a literal
 * `createServerFn(...).handler(...)` (TanStack only strips server code from one written out in full) whose handler calls
 * the untouched original, reached through a `?impl` copy of the same file. The action keeps its own permission check.
 *
 * Arguments travel as an array. A FormData cannot sit inside one, so a call that has a FormData sends that FormData,
 * with the other arguments as JSON beside its entries.
 */
/** "use server" anywhere in the directive prologue, as Next reads it (after "use strict", say). */
function hasDirective(body: Statement[]): boolean {
  for (const node of body) {
    if (node.type !== "ExpressionStatement" || node.directive === undefined) return false;
    if (node.directive === "use server") return true;
  }
  return false;
}

export function bridgeActionModule(code: string, id: string): string | null {
  const { program, errors } = parseSync(/\.[cm]?[jt]sx?$/.test(id) ? id : `${id}.ts`, code);
  if (errors.length) throw new Error(`${id}: ${errors[0]!.message}`);
  const body = program.body as unknown as Statement[];
  if (!hasDirective(body)) return null;

  const names: string[] = [];
  for (const node of body) {
    if (!node.type.startsWith("Export") || node.exportKind === "type") continue;
    const d = node.declaration;
    if (d && (d.declare || d.type === "TSTypeAliasDeclaration" || d.type === "TSInterfaceDeclaration")) continue;
    if (node.type !== "ExportNamedDeclaration" || d?.type !== "FunctionDeclaration" || !d.async || !d.id) {
      throw new Error(`${id}: cannot bridge "${code.slice(node.start, node.start + 60).split("\n")[0]}" in a "use server" module; export plain async functions only`);
    }
    names.push(d.id.name);
  }

  const impl = JSON.stringify(`${id}?impl`);
  return [
    'import { createServerFn } from "@tanstack/react-start";',
    'import { packActionArgs, settle, track, unpackActionArgs } from "virtual:action-args";',
    `import * as impl from ${impl};`,
    ...names.flatMap((name) => [
      `const ${name}$fn = createServerFn({ method: "POST" })`,
      "  .validator(unpackActionArgs)",
      `  .handler(async ({ data }) => track(() => (impl.${name} as (...args: unknown[]) => Promise<never>)(...data)) as never);`,
      `export function ${name}(...args: unknown[]) {`,
      `  return settle(${name}$fn({ data: packActionArgs(args) as never }) as never);`,
      "}",
    ]),
    "",
  ].join("\n");
}

const ARGS_MODULE = "virtual:action-args";

export function serverActions(): Plugin {
  return {
    name: "realm:server-actions",
    enforce: "pre",
    resolveId(source) {
      if (source === ARGS_MODULE) return this.resolve(new URL("./action-args.ts", import.meta.url).pathname);
      return null;
    },
    transform(code, id) {
      const [path = "", query = ""] = id.split("?");
      if (!/\.[cm]?[jt]sx?$/.test(path) || new URLSearchParams(query).has("impl") || !code.includes("use server")) return null;
      // Left alone, such a module would ship its server code to the browser: bridge it or fail the build.
      if (!/\.tsx?$/.test(path) || path.includes("/node_modules/")) {
        if (hasDirective(parseSync(path, code).program.body as unknown as Statement[])) throw new Error(`${path}: cannot bridge this "use server" module (only the app's .ts and .tsx files)`);
        return null;
      }
      const out = bridgeActionModule(code, path);
      return out === null ? null : { code: out, map: null };
    },
  };
}
