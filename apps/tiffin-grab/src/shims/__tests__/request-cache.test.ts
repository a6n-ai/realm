import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as react from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requests = new AsyncLocalStorage<Request>();
vi.mock("cloudflare:workers", () => ({ env: {}, waitUntil: () => {} }));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => {
    const request = requests.getStore();
    if (!request) throw new Error("no request");
    return request;
  },
}));

const getAuthSession = vi.fn();
const ensureActive = vi.fn();
vi.mock("@/lib/runtime/request-cache", () => import("../request-cache"));
vi.mock("@/lib/auth/index", () => ({ auth: { api: { getSession: getAuthSession } } }));
vi.mock("@foundry/auth/session", () => ({
  createGetSession: ({ auth }: { auth: { api: { getSession: (c: object) => unknown } } }) => () => auth.api.getSession({}),
}));
vi.mock("@foundry/auth", () => ({ ensureActiveOrganization: ensureActive }));
vi.mock("@/lib/web/headers", () => ({ headers: async () => new Headers() }));

const { cache } = await import("../request-cache");
const { withRequestContext } = await import("../../worker-context");
const { getSession } = await import("@/lib/auth/session");

/** As src/server.ts and TanStack do: one context per fetch, then the request. */
function serve<T>(fn: () => Promise<T>, { method = "GET", path = "/dashboard", user = "a" } = {}): Promise<T> {
  const request = new Request(`http://x${path}`, { method, headers: { "x-user": user } });
  return withRequestContext(request, () => requests.run(request, fn));
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("per-request cache", () => {
  it("loads once per request for each set of arguments, matched as React matches them", async () => {
    const load = vi.fn(async (_id: bigint, _scope: object) => 1);
    const read = cache(load);
    const scope = {};
    await serve(async () => {
      await Promise.all([read(1n, scope), read(1n, scope)]);
      await read(1n, scope);
      expect(load).toHaveBeenCalledTimes(1);
      await read(2n, scope);
      await read(1n, {});
      expect(load).toHaveBeenCalledTimes(3);
    });
  });

  it("keeps two functions with the same arguments apart", async () => {
    const one = cache((_id: string) => "one");
    const two = cache((_id: string) => "two");
    await serve(async () => expect([one("x"), two("x")]).toEqual(["one", "two"]));
  });

  it("never carries a value into the next request", async () => {
    let user = "a";
    const read = cache(async () => user);
    expect(await serve(read)).toBe("a");
    user = "b";
    expect(await serve(read)).toBe("b");
  });

  it("keeps two concurrent requests of different users apart", async () => {
    const load = vi.fn(async () => {
      const user = requests.getStore()!.headers.get("x-user");
      await tick();
      return user;
    });
    const read = cache(load);
    const twice = async () => {
      const first = read();
      await tick();
      return [await first, await read()];
    };
    const [a, b] = await Promise.all([serve(twice, { user: "a" }), serve(twice, { user: "b" })]);
    expect(a).toEqual(["a", "a"]);
    expect(b).toEqual(["b", "b"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not memoise outside a request, including the front door before TanStack has one", async () => {
    const load = vi.fn(async () => 1);
    const read = cache(load);
    await read();
    await read();
    await withRequestContext(new Request("http://x/"), async () => {
      await read();
      await read();
    });
    expect(load).toHaveBeenCalledTimes(4);
  });

  it("does not keep a rejected promise", async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error("down")).mockResolvedValue("up");
    const read = cache(load);
    await serve(async () => {
      const results = await Promise.allSettled([read(), read()]);
      expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
      expect(load).toHaveBeenCalledTimes(1);
      await expect(read()).resolves.toBe("up");
    });
  });

  it("does not keep a thrown error", async () => {
    const load = vi.fn(() => "up").mockImplementationOnce(() => {
      throw new Error("down");
    });
    const read = cache(load);
    await serve(async () => {
      expect(() => read()).toThrow("down");
      expect(read()).toBe("up");
    });
  });

  it.each([
    ["a write request", { method: "POST" }],
    ["an API route (cron jobs write on GET)", { path: "/api/cron/complete-plans" }],
  ])("reads fresh every time in %s", async (_name, options) => {
    let value = "before";
    const read = cache(async () => value);
    await serve(async () => {
      expect(await read()).toBe("before");
      value = "after";
      expect(await read()).toBe("after");
    }, options);
  });
});

describe("getSession through the per-request cache", () => {
  const staff = (activeOrganizationId: string | null) => ({ user: { id: "usr_a", role: "admin" }, session: { activeOrganizationId } });
  beforeEach(() => {
    getAuthSession.mockReset();
    ensureActive.mockReset();
  });

  it("activates an organization once and every read in the request sees it", async () => {
    getAuthSession.mockResolvedValue(staff(null));
    ensureActive.mockResolvedValue("org_1");
    const orgs = await serve(async () => {
      const both = await Promise.all([getSession(), getSession()]);
      return [...both, await getSession()].map((s) => s?.session.activeOrganizationId);
    });
    expect(orgs).toEqual(["org_1", "org_1", "org_1"]);
    expect(getAuthSession).toHaveBeenCalledTimes(1);
    expect(ensureActive).toHaveBeenCalledTimes(1);
  });

  it("sees a switched organization in the same action request", async () => {
    getAuthSession.mockResolvedValueOnce(staff("org_1")).mockResolvedValue(staff("org_2"));
    const orgs = await serve(async () => [(await getSession())?.session.activeOrganizationId, (await getSession())?.session.activeOrganizationId], { method: "POST" });
    expect(orgs).toEqual(["org_1", "org_2"]);
  });
});

describe("wiring", () => {
  const root = join(import.meta.dirname, "../../..");

  it("is React's own cache under Next", async () => {
    const helper = await vi.importActual<{ cache: unknown }>("@/lib/runtime/request-cache");
    expect(helper.cache).toBe(react.cache);
  });

  it("is swapped for this shim in the TanStack build", () => {
    expect(readFileSync(join(root, "vite.config.mts"), "utf8")).toContain('"@/lib/runtime/request-cache": fileURLToPath(new URL("./src/shims/request-cache.ts"');
  });

  it("leaves no lib file on React's cache, which does nothing in the TanStack build", () => {
    const stray = readdirSync(join(root, "lib"), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && f !== join("runtime", "request-cache.ts"))
      .filter((f) => /(import|export)\s*\{[^}]*\bcache\b[^}]*\}\s*from\s*["']react["']/.test(readFileSync(join(root, "lib", f), "utf8")));
    expect(stray).toEqual([]);
  });
});
