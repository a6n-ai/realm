import { describe, expect, it, vi } from "vitest";

const waitUntil = vi.fn();
let current: Request | null = null;
vi.mock("cloudflare:workers", () => ({ env: { X: 1 }, waitUntil }));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => {
    if (!current) throw new Error("no request");
    return current;
  },
}));

const { getCloudflareContext } = await import("../opennext-cloudflare");

describe("getCloudflareContext shim", () => {
  it("reads the bindings from cloudflare:workers", () => {
    expect(getCloudflareContext().env.X).toBe(1);
  });
  it("hands waitUntil through", () => {
    const p = Promise.resolve();
    getCloudflareContext().ctx.waitUntil(p);
    expect(waitUntil).toHaveBeenCalledWith(p);
  });
  it("gives one ctx object per request, because the per-request database client is keyed on it", () => {
    current = new Request("http://x/a");
    const first = getCloudflareContext().ctx;
    expect(getCloudflareContext().ctx).toBe(first);
    current = new Request("http://x/b");
    expect(getCloudflareContext().ctx).not.toBe(first);
  });
  it("still works outside a request", () => {
    current = null;
    expect(getCloudflareContext().ctx).toBe(getCloudflareContext().ctx);
  });
});
