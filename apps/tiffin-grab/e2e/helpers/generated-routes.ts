import { existsSync, readFileSync } from "node:fs";

export type GeneratedRoute = { route: string; path: string; area: "admin" | "customer" | "public"; status: number; finalPath: string; h1: string | null };

/** Routes captured by scripts/capture-routes.ts that answered cleanly, for one area. */
export function generatedFor(area: GeneratedRoute["area"]): GeneratedRoute[] {
  const file = "e2e/routes.generated.json";
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, "utf8")) as GeneratedRoute[]).filter((r) => r.area === area && r.status > 0 && r.status < 400);
}

export const headingPattern = (h1: string | null) => (h1 ? new RegExp(h1.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : undefined);
