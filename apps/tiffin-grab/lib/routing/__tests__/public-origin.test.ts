import { afterEach, describe, expect, it, vi } from "vitest";
import { healthOrigin, planTypeForHost, publicOrigin } from "../apex";

describe("publicOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("drops app. so canonicals name the apex", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://app.tiffingrab.ca");
    expect(publicOrigin()).toBe("https://tiffingrab.ca");
  });

  it("keeps hosts without app. as they are", () => {
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    expect(publicOrigin()).toBe("http://localhost:3000");
  });
});

describe("healthOrigin and planTypeForHost", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("names health.<apex>, and keeps hosts without app. as they are", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://app.tiffingrab.ca");
    expect(healthOrigin()).toBe("https://health.tiffingrab.ca");
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    expect(healthOrigin()).toBe("http://localhost:3000");
  });

  it("maps health. hosts to the healthy template and every other host to tiffin", () => {
    expect(planTypeForHost("health.tiffingrab.ca")).toBe("healthy");
    expect(planTypeForHost("Health.localhost:3000")).toBe("healthy");
    for (const h of ["tiffingrab.ca", "app.tiffingrab.ca", "localhost:3000", null, undefined]) expect(planTypeForHost(h)).toBe("tiffin");
  });
});
