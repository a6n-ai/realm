import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" || name === "__tests__" ? [] : walk(p);
    return /\.tsx?$/.test(name) && !/\.(test|spec|gen)\.tsx?$/.test(name) ? [p] : [];
  });

// A brand with its flag on must reach the old engine through none of these. A new caller has to call the gate too.
const CREATES_OR_SENDS = /\b(createCampaign|sendCampaign|scheduleCampaign|duplicateCampaign|retriggerCampaign|setCampaignBrand)\(/;
const GATED = /\bassert(Campaign)?OldEngineOpen\(/;
// Retrigger with no listIds re-runs the old campaign's own audience and stays open; a gate that only fires for listIds is the accepted form.
const RETRIGGER_ROUTE = /retrigger[\\/]route\.ts$/;
const GATED_WHEN_LIST_IDS = /\blistIds\?\.length\b[^]*?\bassertCampaignOldEngineOpen\(/;

// These call Relay over the RELAY binding, not the old engine; they share verbs with it by name only.
const RELAY_SIDE = /lib[\\/]relay[\\/]client\.ts$|src[\\/]lib[\\/]relay-embed\.fns\.ts$|lib[\\/]customer-groups[\\/]group-lists\.d1\.ts$/;
// The wire layer only binds the db to the engine and exports the gate; each route that calls it is checked below.
const WIRE_BINDING = /lib[\\/]wire[\\/]campaign-routes\.d1\.ts$/;
// The D1 copy of the old engine is library code like the @relay/engine package (never walked); its callers must still call the gate.
const ENGINE_LIBRARY = /lib[\\/]notifications[\\/]engine[\\/]/;

describe("old engine callers", () => {
  const callers = ["app", "lib", "src"]
    .flatMap(walk)
    .filter((path) => !RELAY_SIDE.test(path) && !ENGINE_LIBRARY.test(path) && !WIRE_BINDING.test(path))
    .map((path) => ({ path, text: readFileSync(path, "utf8") }))
    .filter((f) => CREATES_OR_SENDS.test(f.text));

  it("finds the known callers", () => {
    expect(callers.length).toBeGreaterThanOrEqual(7);
  });

  it.each(callers.map((f) => [f.path, f.text] as const))("%s asks the gate first", (path, text) => {
    expect(text).toMatch(RETRIGGER_ROUTE.test(path) ? GATED_WHEN_LIST_IDS : GATED);
  });
});
