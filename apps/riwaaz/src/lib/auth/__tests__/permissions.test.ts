import { describe, expect, test } from "vitest";
import { ALL_PERMISSIONS, appStatement, PERMISSION_GROUPS, staticAllows } from "../permissions";

describe("organisation roles", () => {
  test("app resources: members work enquiries and read the catalogue; admins also change it", () => {
    expect(appStatement).toEqual({ catalog: ["read", "update"], enquiry: ["read", "create", "update"], settings: ["read", "update"] });
    for (const p of ["enquiry:read", "enquiry:create", "enquiry:update", "catalog:read", "settings:read"] as const) expect(staticAllows("member", p), p).toBe(true);
    for (const p of ["catalog:update", "settings:update"] as const) {
      expect(staticAllows("member", p), p).toBe(false);
      expect(staticAllows("admin", p), p).toBe(true);
      expect(staticAllows("owner", p), p).toBe(true);
    }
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
