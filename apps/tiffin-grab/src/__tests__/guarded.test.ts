import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePagePermission = vi.fn(async (_perms: Record<string, string[]>) => {});
vi.mock("@/lib/auth/guards", () => ({ requirePagePermission }));
// The server function builder, reduced to what the helper calls: the handler comes back as a plain function taking { data }.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({ validator: () => ({ handler: (h: unknown) => h }), handler: (h: unknown) => h }),
}));

const { guardedFn, publicFn, GUARDED_REGISTRY } = await import("../lib/guarded.fns");
type Fn = (arg: { data: unknown }) => Promise<unknown>;

beforeEach(() => {
  requirePagePermission.mockReset();
  requirePagePermission.mockResolvedValue(undefined);
});

describe("guardedFn", () => {
  it("checks the permission before the handler runs, and a refusal means the handler never runs", async () => {
    const handler = vi.fn(async () => "data");
    const fn = guardedFn({ name: "t1", permission: { notification: ["read"] } }, handler) as unknown as Fn;
    requirePagePermission.mockRejectedValueOnce(new Error("forbidden"));
    await expect(fn({ data: undefined })).rejects.toThrow("forbidden");
    expect(handler).not.toHaveBeenCalled();
    expect(requirePagePermission).toHaveBeenCalledWith({ notification: ["read"] });
  });

  it("runs the handler once with the input after the check passes", async () => {
    const handler = vi.fn(async (input: { a: string }) => input.a);
    const fn = guardedFn({ name: "t2", permission: { order: ["read"] } }, handler) as unknown as Fn;
    await expect(fn({ data: { a: "x" } })).resolves.toBe("x");
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith({ a: "x" });
  });

  it("registers its name and permission", () => {
    guardedFn({ name: "t3", permission: { order: ["read"] } }, async () => null);
    expect(GUARDED_REGISTRY).toContainEqual({ name: "t3", permission: { order: ["read"] } });
  });
});

describe("publicFn", () => {
  it("needs a reason, because a server function is a public endpoint", () => {
    expect(() => publicFn({ name: "p1", reason: "" }, async () => null)).toThrow(/reason/);
  });
  it("does not check a permission and registers as public with its reason", async () => {
    const fn = publicFn({ name: "p2", reason: "app-wide display settings" }, async () => "ok") as unknown as Fn;
    await expect(fn({ data: undefined })).resolves.toBe("ok");
    expect(requirePagePermission).not.toHaveBeenCalled();
    expect(GUARDED_REGISTRY).toContainEqual({ name: "p2", permission: "public", reason: "app-wide display settings" });
  });
});
