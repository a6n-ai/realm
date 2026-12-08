import { fileURLToPath } from "node:url";

const SHIMS = {
  "next/navigation": "next-navigation.ts",
  "next/server": "next-server.ts",
  "next/headers": "next-headers.ts",
  "next/cache": "next-cache.ts",
  "next/link": "next-link.tsx",
  "next/image": "next-image.tsx",
  "next/dynamic": "next-dynamic.tsx",
  "next/error": "next-error.tsx",
  "next/font/google": "next-font.ts",
  "next/font/local": "next-font.ts",
};

/** Shims for next/*, so shared code compiles unchanged (deleted in the final phase). A dependency may spell an import
 *  with ".js" (better-auth does for next/headers), and an alias does not cover that by itself. */
export function nextAliases(root: URL): Record<string, string> {
  return Object.fromEntries(
    Object.entries(SHIMS).flatMap(([name, file]) => {
      const path = fileURLToPath(new URL(`./src/shims/${file}`, root));
      return [[name, path], [`${name}.js`, path]];
    }),
  );
}
