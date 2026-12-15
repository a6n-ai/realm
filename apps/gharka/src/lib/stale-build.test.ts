import { describe, expect, it } from "vitest";
import { autoReloadSpent, claimAutoReload, failedFile, isStaleBuildError } from "./stale-build";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe("isStaleBuildError", () => {
  it("matches the browser's lazy chunk failures", () => {
    expect(isStaleBuildError(new Error("Failed to fetch dynamically imported module: /assets/x.js"))).toBe(true);
    expect(isStaleBuildError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    expect(isStaleBuildError(new Error("Something else"))).toBe(false);
  });
});

describe("one automatic reload per minute", () => {
  it("allows the first reload and refuses the next within a minute", () => {
    const store = memory();
    expect(autoReloadSpent(store, 1_000)).toBe(false);
    expect(claimAutoReload(store, 1_000)).toBe(true);
    expect(autoReloadSpent(store, 30_000)).toBe(true);
    expect(claimAutoReload(store, 30_000)).toBe(false);
  });

  it("allows another after the minute has passed", () => {
    const store = memory();
    claimAutoReload(store, 1_000);
    expect(autoReloadSpent(store, 61_001)).toBe(false);
    expect(claimAutoReload(store, 61_001)).toBe(true);
  });

  it("does not loop when storage is unavailable", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(autoReloadSpent(broken)).toBe(true);
    expect(claimAutoReload(broken)).toBe(false);
  });
});

describe("failedFile", () => {
  it("names the asset the browser could not fetch", () => {
    expect(failedFile("Failed to fetch dynamically imported module: https://app.gharka.a6n.ai/assets/support-B2pprFuT.js")).toBe("/assets/support-B2pprFuT.js");
    expect(failedFile("Unable to preload CSS for /assets/x-1.css")).toBe("/assets/x-1.css");
    expect(failedFile("nothing here")).toBeNull();
  });
});
