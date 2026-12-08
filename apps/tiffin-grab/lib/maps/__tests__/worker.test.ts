import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { MAPLIBRE_WORKER } from "../worker";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const pkg = createRequire(import.meta.url).resolve("maplibre-gl/package.json");

it("serves the worker of the installed MapLibre version", () => {
  const { version } = JSON.parse(readFileSync(pkg, "utf8")) as { version: string };
  expect(MAPLIBRE_WORKER).toBe(`/vendor/maplibre-gl-worker-${version}.mjs`);
  const served = readFileSync(join(APP, "public", MAPLIBRE_WORKER));
  expect(served.equals(readFileSync(join(dirname(pkg), "dist/maplibre-gl-worker.mjs")))).toBe(true);
});

it.each(["components/maps/static-map-client.tsx", "app/(dashboard)/dashboard/delivery/charges/delivery-clients.tsx"])(
  "%s sets the worker before it draws a map",
  (file) => expect(readFileSync(join(APP, file), "utf8")).toContain('import "@/lib/maps/worker";'),
);
