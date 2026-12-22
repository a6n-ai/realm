import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePagePermission = vi.fn(async (_perms: Record<string, string[]>) => {});
vi.mock("@/lib/auth/guards.d1", () => ({ requirePagePermission }));

const { guard, publicAccess } = await import("../lib/guarded");

beforeEach(() => requirePagePermission.mockReset().mockResolvedValue(undefined));

describe("guard", () => {
  it("asks for exactly the permission it is given", async () => {
    await guard({ notification: ["read"] });
    expect(requirePagePermission).toHaveBeenCalledWith({ notification: ["read"] });
  });
  it("lets a refusal through, so the code after it never runs", async () => {
    requirePagePermission.mockRejectedValueOnce(new Error("forbidden"));
    const after = vi.fn();
    await expect(
      (async () => {
        await guard({ order: ["read"] });
        after();
      })(),
    ).rejects.toThrow("forbidden");
    expect(after).not.toHaveBeenCalled();
  });
});

describe("publicAccess", () => {
  it("needs a reason, because a server function is a public endpoint", () => {
    expect(() => publicAccess("  ")).toThrow(/reason/);
    expect(() => publicAccess("display settings")).not.toThrow();
  });
  it("checks no permission", () => {
    publicAccess("display settings");
    expect(requirePagePermission).not.toHaveBeenCalled();
  });
});
