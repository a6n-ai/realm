import { readdirSync } from "node:fs";
import { join, relative } from "node:path";

export type AppRoute = { route: string; file: string; dynamic: boolean };

/**
 * Every page under the TanStack routes directory as a URL route: layouts (route.tsx, _auth.tsx), the splat and the api
 * and well-known folders left out, pathless "_group" folders removed, "$id" written "[id]". Public site pages sit under
 * "/site/[org]": the front door rewrites a host to that, and the route lists key them so.
 */
export function listRoutes(root = "src/routes"): AppRoute[] {
  const out: AppRoute[] = [];
  const walk = (dir: string, segments: string[]) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name === "api" || entry.name === "[.]well-known") continue;
        const own = entry.name === "_site" ? ["site", "[org]"] : entry.name.startsWith("_") ? [] : [entry.name.replace(/^\$(.+)$/, "[$1]")];
        walk(join(dir, entry.name), [...segments, ...own]);
      } else if (entry.name.endsWith(".tsx") && !/^(route|_.*|\$)\.tsx$/.test(entry.name)) {
        const name = entry.name.slice(0, -".tsx".length).replace(/^\$(.+)$/, "[$1]");
        const route = `/${(name === "index" ? segments : [...segments, name]).join("/")}`;
        out.push({ route, file: relative(".", join(dir, entry.name)), dynamic: route.includes("[") });
      }
    }
  };
  walk(root, []);
  return out.sort((a, b) => a.route.localeCompare(b.route));
}
