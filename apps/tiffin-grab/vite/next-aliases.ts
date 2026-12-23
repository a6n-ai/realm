import { fileURLToPath } from "node:url";

const SHIMS = {
  "next/navigation": "navigation.ts",
  "next/server": "server.ts",
  "next/headers": "headers.ts",
  "next/cache": "cache.ts",
  "next/link": "link.tsx",
  "next/image": "image.tsx",
  "next/dynamic": "dynamic.tsx",
  "next/error": "error.tsx",
  "next/font/google": "font.ts",
  "next/font/local": "font.ts",
};

/** next/* -> lib/web, for shared packages that still import next (removed once Foundry/Relay are framework agnostic). App code imports @/lib/web/*
 *  directly. A dependency may spell an import with ".js" (better-auth does for next/headers), and an alias does not cover that by itself. */
export function nextAliases(root: URL): Record<string, string> {
  return Object.fromEntries(
    Object.entries(SHIMS).flatMap(([name, file]) => {
      const path = fileURLToPath(new URL(`./lib/web/${file}`, root));
      return [[name, path], [`${name}.js`, path]];
    }),
  );
}
