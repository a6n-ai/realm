// @vitest-db
import { describe, expect, it } from "vitest";
import { funnelShellData } from "../funnel-shell.page-data";

const jar = (mode?: string) => ({ get: (name: string) => (name === "tg_mode" && mode ? { value: mode } : undefined) });

describe("funnelShellData", () => {
  it("lets the template cookie win on subscribe and checkout, and the host elsewhere", async () => {
    for (const route of ["/subscribe", "/checkout"]) {
      expect((await funnelShellData({ host: "app.tiffingrab.ca", cookies: jar("healthy"), route })).mode).toBe("healthy");
    }
    expect((await funnelShellData({ host: "app.tiffingrab.ca", cookies: jar("healthy"), route: "/activate/TG-1" })).mode).toBe("tiffin");
  });

  it("takes ?mode= over an older cookie, and ignores any other value", async () => {
    expect((await funnelShellData({ host: "localhost", cookies: jar("healthy"), route: "/subscribe", mode: "tiffin" })).mode).toBe("tiffin");
    expect((await funnelShellData({ host: "localhost", cookies: jar("healthy"), route: "/subscribe", mode: "x" })).mode).toBe("healthy");
  });
});
