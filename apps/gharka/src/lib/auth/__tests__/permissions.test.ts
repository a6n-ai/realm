import { describe, expect, test } from "vitest";
import { ALL_PERMISSIONS, appStatement, PERMISSION_GROUPS, staticAllows } from "../permissions";

describe("organisation roles", () => {
  test("app resources: members read the kitchen and add customers; admins also change both", () => {
    expect(appStatement).toEqual({ kitchen: ["read", "update", "labels"], customer: ["read", "create", "update"], order: ["read", "create", "update", "cancel"], inquiry: ["read", "create", "update"], payment: ["read", "create", "refund", "settings"], discount: ["read", "update"], wallet: ["read", "adjust"], settings: ["read", "update"], notification: ["read", "write", "send"], ticket: ["read", "create", "update"], analytics: ["read"] });
    expect(staticAllows("member", "inquiry:update")).toBe(true);
    expect(staticAllows("member", "order:update")).toBe(true);
    expect(staticAllows("member", "order:cancel")).toBe(false);
    expect(staticAllows("member", "customer:create")).toBe(true);
    expect(staticAllows("member", "customer:update")).toBe(false);
    expect(staticAllows("admin", "customer:update")).toBe(true);
    expect(staticAllows("member", "kitchen:read")).toBe(true);
    expect(staticAllows("member", "kitchen:update")).toBe(false);
    expect(staticAllows("admin", "kitchen:update")).toBe(true);
    // Customer names on the day list are granted apart from recipes and menus.
    for (const role of ["owner", "admin", "member"] as const) expect(staticAllows(role, "kitchen:labels"), role).toBe(true);
    // Members take payments; refunds and connecting Stripe are for owners and admins.
    expect(staticAllows("member", "payment:create")).toBe(true);
    expect(staticAllows("member", "payment:refund")).toBe(false);
    expect(staticAllows("member", "payment:settings")).toBe(false);
    expect(staticAllows("admin", "payment:settings")).toBe(true);
    expect(staticAllows("member", "discount:update")).toBe(false);
    expect(staticAllows("member", "wallet:adjust")).toBe(false);
    expect(staticAllows("admin", "wallet:adjust")).toBe(true);
    // Campaigns: members see them; drafting is for owners and admins, and so is sending to customers.
    expect(staticAllows("member", "notification:read")).toBe(true);
    expect(staticAllows("member", "notification:write")).toBe(false);
    expect(staticAllows("member", "notification:send")).toBe(false);
    expect(staticAllows("admin", "notification:send")).toBe(true);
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
