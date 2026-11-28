import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

describe("catalog SERVICES", () => {
  it("has a service for every catalog resource", async () => {
    const { missingServices } = await import("./services");
    expect(missingServices()).toEqual([]);
  });
});
