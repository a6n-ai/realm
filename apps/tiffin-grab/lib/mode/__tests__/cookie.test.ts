import { afterEach, describe, expect, it, vi } from "vitest";
import { modeCookieOptions, parseMode, setModeCookie } from "../cookie";

afterEach(() => vi.unstubAllEnvs());

describe("tg_mode cookie", () => {
  it("parses only PLAN_TYPES", () => {
    expect(parseMode("healthy")).toBe("healthy");
    expect(parseMode("tiffin")).toBe("tiffin");
    for (const bad of ["jain", "", null, undefined, "HEALTHY"]) expect(parseMode(bad)).toBeNull();
  });

  it("lasts a year, is Lax, readable by the client and on the registrable domain", () => {
    vi.stubEnv("NODE_ENV", "production");
    const set = vi.fn();
    setModeCookie({ set }, "healthy", "health.tiffingrab.ca");
    const [name, value, options] = set.mock.calls[0]!;
    expect([name, value]).toEqual(["tg_mode", "healthy"]);
    expect(options).toMatchObject({ maxAge: 31_536_000, sameSite: "lax", httpOnly: false, path: "/", domain: "tiffingrab.ca" });
  });

  it("stays host-only on localhost", () => {
    expect(modeCookieOptions("localhost")).not.toHaveProperty("domain");
  });
});
