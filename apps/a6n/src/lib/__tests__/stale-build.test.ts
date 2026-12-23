import { describe, expect, it } from "vitest";
import { isStaleBuildError } from "../stale-build";

describe("isStaleBuildError", () => {
  it("matches chunk-load failures from each browser", () => {
    expect(isStaleBuildError(new TypeError("Failed to fetch dynamically imported module: https://app.a6n.ai/assets/roles-abc.js"))).toBe(true);
    expect(isStaleBuildError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isStaleBuildError(new TypeError("error loading dynamically imported module"))).toBe(true);
  });
  it("leaves other errors alone", () => {
    expect(isStaleBuildError(new Error("not_found"))).toBe(false);
    expect(isStaleBuildError(undefined)).toBe(false);
  });
});
