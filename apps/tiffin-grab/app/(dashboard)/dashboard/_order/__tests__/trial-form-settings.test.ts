import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requirePermission: vi.fn(), getTrialSettings: vi.fn(), resolveRequestOrg: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/tenant/resolve-request-org", () => ({ resolveRequestOrg: mocks.resolveRequestOrg }));
vi.mock("@/lib/trial/trial-settings.service", () => ({ getTrialSettings: mocks.getTrialSettings }));

const { trialFormSettings } = await import("../actions");

describe("trialFormSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveRequestOrg.mockResolvedValue("org-1");
    mocks.getTrialSettings.mockResolvedValue({});
  });

  it("reads the picked category's trial settings", async () => {
    await trialFormSettings("healthy");
    expect(mocks.requirePermission).toHaveBeenCalledWith({ order: ["read"] });
    expect(mocks.getTrialSettings).toHaveBeenCalledWith("org-1", "healthy");
  });

  it("defaults to Indian", async () => {
    await trialFormSettings();
    expect(mocks.getTrialSettings).toHaveBeenCalledWith("org-1", "tiffin");
  });
});
