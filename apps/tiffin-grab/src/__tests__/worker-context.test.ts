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

const { withRequestContext } = await import("../worker-context");
const { getCloudflareContext } = await import("@/lib/runtime/cloudflare-context");
const { runInBackground } = await import("@foundry/cloud/background");

describe("getCloudflareContext", () => {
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
  it("keys a whole fetch, including work done before TanStack sets up its request (the front door's org lookup)", async () => {
    current = null; // getRequest() throws here, as in the front door.
    const during = async () => {
      await Promise.resolve();
      return getCloudflareContext().ctx;
    };
    const a1 = await withRequestContext(new Request("http://x/a"), during);
    const a2 = await withRequestContext(new Request("http://x/b"), during);
    expect(a1).not.toBe(a2);
    const same = new Request("http://x/c");
    const [c1, c2] = await withRequestContext(same, async () => [await during(), await during()]);
    expect(c1).toBe(c2);
    expect(c1).not.toBe(getCloudflareContext().ctx); // Never the shared outside-request object.
  });
  it("still works outside a request", () => {
    current = null;
    expect(getCloudflareContext().ctx).toBe(getCloudflareContext().ctx);
  });
});

describe("runInBackground", () => {
  it("is kept alive by the Worker's waitUntil, wired when the entry loads", async () => {
    waitUntil.mockClear();
    runInBackground(async () => {}, "test");
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await waitUntil.mock.calls[0]![0];
  });
});
