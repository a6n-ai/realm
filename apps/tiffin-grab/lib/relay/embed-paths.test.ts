import { describe, expect, it } from "vitest";
import { relayPath } from "./embed-paths";

describe("relayPath", () => {
  it("keeps the brand on every screen, and leaves TiffinGrab's URLs plain", () => {
    expect(relayPath("tiffin", { kind: "list" })).toBe("/dashboard/notifications/campaigns");
    expect(relayPath("tiffin", { kind: "view", id: "c1" })).toBe("/dashboard/notifications/campaigns/c1");
    expect(relayPath("health", { kind: "list" })).toBe("/dashboard/notifications/campaigns?site=healthgrab");
    expect(relayPath("health", { kind: "view", id: "c1" })).toBe("/dashboard/notifications/campaigns/c1?site=healthgrab");
    expect(relayPath("health", { kind: "form" })).toBe("/dashboard/notifications/campaigns/new?site=healthgrab");
    expect(relayPath("health", { kind: "form", id: "c1" })).toBe("/dashboard/notifications/campaigns/new?site=healthgrab&edit=c1");
    expect(relayPath("tiffin", { kind: "form", id: "c1" })).toBe("/dashboard/notifications/campaigns/new?edit=c1");
  });

  it("encodes an id that is not path safe", () => {
    expect(relayPath("tiffin", { kind: "view", id: "a/b" })).toBe("/dashboard/notifications/campaigns/a%2Fb");
  });
});
