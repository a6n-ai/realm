import { describe, expect, it } from "vitest";
import { apexRedirects } from "../apex";

describe("apexRedirects", () => {
  it.each(["/me", "/login", "/dashboard", "/subscribe"])("the apex sends %s to app.", (p) => {
    expect(apexRedirects(p, "tiffingrab.ca")).toBe(true);
  });
  it.each(["/", "/menu", "/pricing", "/faq"])("the apex serves %s itself", (p) => {
    expect(apexRedirects(p, "tiffingrab.ca")).toBe(false);
  });
  it("app. and hosts without an apex serve everything", () => {
    expect(apexRedirects("/me", "app.tiffingrab.ca")).toBe(false);
    expect(apexRedirects("/me", "localhost")).toBe(false);
  });
});
