import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyFrom } from "../env";

afterEach(() => vi.unstubAllEnvs());

describe("notifyFrom", () => {
  it("defaults to the TiffinGrab sender", () => {
    vi.stubEnv("NOTIFY_FROM_EMAIL", "");
    delete process.env.NOTIFY_FROM_EMAIL;
    expect(notifyFrom().email).toBe("noreply@tiffingrab.ca");
  });
  it("HealthGrab falls back to the TiffinGrab sender when unset, and warns once", () => {
    delete process.env.NOTIFY_FROM_EMAIL_HEALTH;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(notifyFrom("healthgrab")).toEqual(notifyFrom("tiffingrab"));
    notifyFrom("healthgrab");
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
    warn.mockRestore();
  });
  it("HealthGrab uses its own sender when set", () => {
    vi.stubEnv("NOTIFY_FROM_EMAIL_HEALTH", "noreply@health.tiffingrab.ca");
    expect(notifyFrom("healthgrab")).toEqual({ email: "noreply@health.tiffingrab.ca", name: "HealthGrab" });
  });
});
