import { describe, expect, it } from "vitest";
import { grantsFor } from "./embed-grants";

describe("grantsFor", () => {
  it("read gives read on campaigns and logs only", () => {
    expect(grantsFor(["read"])).toEqual({ campaign: ["read"], log: ["read"] });
  });

  it("write adds campaign and template writes", () => {
    expect(grantsFor(["read", "write"])).toEqual({
      campaign: ["read", "write"],
      template: ["read", "write"],
      log: ["read"],
    });
  });

  it("send adds send on campaigns", () => {
    expect(grantsFor(["read", "write", "send"])).toEqual({
      campaign: ["read", "write", "send"],
      template: ["read", "write"],
      log: ["read"],
    });
  });

  it("send alone never grants write or template", () => {
    expect(grantsFor(["send"])).toEqual({ campaign: ["send"] });
  });

  it("no verbs means no grants", () => {
    expect(grantsFor([])).toBeNull();
  });

  it("ignores unknown verbs", () => {
    expect(grantsFor(["delete", "admin"])).toBeNull();
    expect(grantsFor(["read", "delete"])).toEqual({ campaign: ["read"], log: ["read"] });
  });

  it("never returns a verb outside the allowed set", () => {
    const allowed = { campaign: ["read", "write", "send"], template: ["read", "write"], log: ["read"] };
    for (const verbs of [["read"], ["write"], ["send"], ["read", "write", "send", "delete", "*"]]) {
      const grants = grantsFor(verbs) ?? {};
      for (const [resource, actions] of Object.entries(grants)) {
        expect(Object.keys(allowed)).toContain(resource);
        for (const a of actions) expect(allowed[resource as keyof typeof allowed]).toContain(a);
      }
    }
  });
});
