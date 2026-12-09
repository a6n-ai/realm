import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DIR = fileURLToPath(new URL("../../../app/(dashboard)/dashboard/settings/google/", import.meta.url));
const ROUTES = fileURLToPath(new URL("../../../src/routes/dashboard/settings/", import.meta.url));

describe("Settings → Google", () => {
  // Owner rule: new admin UI is @foundry/ui and design-system parts, not ReUI or shadcn.
  it("imports nothing from ReUI or components/ui", () => {
    const offenders = readdirSync(DIR).filter((f) => /@\/components\/(reui|ui)\//.test(readFileSync(DIR + f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("keeps ReUI out of the Google Reviews page", () => {
    expect(readFileSync(ROUTES + "google-reviews.tsx", "utf8")).not.toMatch(/@\/components\/(reui|ui)\//);
  });
});
