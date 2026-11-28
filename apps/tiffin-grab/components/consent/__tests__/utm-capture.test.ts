import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

function browser(search: string) {
  const jar: string[] = [];
  vi.stubGlobal("location", { search, hostname: "tiffingrab.ca", protocol: "https:", pathname: "/" });
  vi.stubGlobal("document", {
    get cookie() {
      return jar.join("; ");
    },
    set cookie(v: string) {
      jar.push(v);
    },
    createElement: () => ({}),
    querySelector: () => null,
    body: { appendChild: () => {} },
  });
  return jar;
}

describe("accepting the banner after landing", () => {
  it("writes tg_utm from the landing URL", async () => {
    const jar = browser("?utm_source=fb&utm_medium=cpc&utm_campaign=spring");
    const { saveConsent } = await import("../cookie-consent");
    saveConsent(true);
    const utm = jar.find((c) => c.startsWith("tg_utm="))!;
    expect(decodeURIComponent(utm.split(";")[0]!.slice(7))).toBe('{"source":"fb","medium":"cpc","campaign":"spring"}');
    expect(utm).toContain("Max-Age=604800");
    expect(utm).toContain("SameSite=Lax");
    expect(utm).toContain("Domain=.tiffingrab.ca");
  });
  it("expires tg_utm on host and apex when consent is rejected or withdrawn", async () => {
    const jar = browser("");
    const { saveConsent } = await import("../cookie-consent");
    saveConsent(false);
    expect(jar).toContain("tg_utm=; Max-Age=0; Path=/");
    expect(jar).toContain("tg_utm=; Max-Age=0; Path=/; Domain=.tiffingrab.ca");
  });
  it("writes nothing when declined or untagged", async () => {
    const declined = browser("?utm_source=fb");
    const { saveConsent } = await import("../cookie-consent");
    saveConsent(false);
    expect(declined.some((c) => c.startsWith("tg_utm=") && !c.includes("Max-Age=0"))).toBe(false);
    const untagged = browser("");
    saveConsent(true);
    expect(untagged.some((c) => c.startsWith("tg_utm="))).toBe(false);
  });
});
