import { describe, expect, test } from "vitest";
import { ALL_PERMISSIONS, appStatement, PERMISSION_GROUPS, staticAllows } from "../permissions";

describe("organisation roles", () => {
  test("the kitchen is the app's only resource: members read it, admins also change it", () => {
    expect(appStatement).toEqual({ kitchen: ["read", "update"] });
    expect(staticAllows("member", "kitchen:read")).toBe(true);
    expect(staticAllows("member", "kitchen:update")).toBe(false);
    expect(staticAllows("admin", "kitchen:update")).toBe(true);
  });

  test("member cannot manage people, teams or roles", () => {
    for (const p of ["member:create", "member:update", "member:delete", "invitation:create", "team:create", "ac:create"] as const) {
      expect(staticAllows("member", p), p).toBe(false);
      expect(staticAllows("admin", p), p).toBe(true);
    }
  });

  test("only the owner may delete the organisation", () => {
    expect(staticAllows("owner", "organization:delete")).toBe(true);
    expect(staticAllows("admin", "organization:delete")).toBe(false);
  });

  test("the permission grid only offers real permissions", () => {
    for (const g of PERMISSION_GROUPS) for (const a of g.actions) expect(ALL_PERMISSIONS).toContain(a.permission);
  });
});
