import { describe, expect, it, test } from "vitest";
import { builtInPermissions } from "../../auth/permissions";
import { parseScope } from "../scope";
import { allowedTabs } from "../tabs";

const NOW = Date.parse("2026-12-27T12:00:00Z");

describe("parseScope", () => {
  it("falls back to this month on bad or reversed dates", () => {
    for (const s of [{}, { from: "abc", to: "2026-01-01" }, { from: "2026-02-30", to: "2026-03-01" }, { from: "2026-03-02", to: "2026-03-01" }]) {
      expect(parseScope(s, NOW)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    }
  });

  it("uses Dubai day edges", () => {
    const s = parseScope({ from: "2026-12-31", to: "2026-12-31" }, NOW);
    expect(s.fromMs).toBe(Date.parse("2026-12-31T00:00:00+04:00"));
    expect(s.toMs).toBe(Date.parse("2026-12-31T23:59:59.999+04:00"));
  });
});

describe("analytics access", () => {
  it("is closed to members and open to owners and admins", () => {
    expect(allowedTabs(builtInPermissions("member"))).toEqual([]);
    expect(allowedTabs(builtInPermissions("admin"))).toHaveLength(9);
    expect(allowedTabs(builtInPermissions("owner"))).toHaveLength(9);
  });

  it("hides a tab whose data the role may not read", () => {
    expect(allowedTabs(["analytics:read", "ticket:read"])).toEqual(["complaints"]);
    expect(allowedTabs(["payment:read", "order:read"])).toEqual([]);
  });
});

test("the area filter is dropped without customer:read", () => {
  const search = { area: "Dubai|marina" };
  expect(parseScope(search, Date.now()).area).toBeUndefined();
  expect(parseScope(search, Date.now(), ["customer:read"]).area).toBe("Dubai|marina");
});
