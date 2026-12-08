import { readdirSync } from "node:fs";
import { join } from "node:path";

export type AppRoute = { route: string; file: string; dynamic: boolean };

/** Every page.tsx under a Next app directory as a URL route: route groups "(x)" removed, dynamic segments "[id]" kept. */
export function listAppRoutes(root: string): AppRoute[] {
  const out: AppRoute[] = [];
  const walk = (dir: string, segments: string[]) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const isGroup = entry.name.startsWith("(") && entry.name.endsWith(")");
        walk(join(dir, entry.name), isGroup ? segments : [...segments, entry.name]);
      } else if (entry.name === "page.tsx") {
        const route = `/${segments.join("/")}`;
        out.push({ route, file: join(dir, entry.name), dynamic: route.includes("[") });
      }
    }
  };
  walk(root, []);
  return out.sort((a, b) => a.route.localeCompare(b.route));
}
