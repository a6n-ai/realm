import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as robots } from "@/app/robots.txt/route";

const leases = new Set<string>();
const acquire = vi.fn(async (k: string) => (leases.has(k) ? false : (leases.add(k), true)));
vi.mock("@/lib/runtime/lease", () => ({ acquireLease: (k: string) => acquire(k) }));
const get = vi.fn();
const sync = vi.fn();
vi.mock("../merchant/config", () => ({ googleMerchant: { get: () => get() }, runMerchantSync: () => sync() }));

const { runMerchantDaily } = await import("../merchant/daily");

beforeEach(() => {
  leases.clear();
  acquire.mockClear();
  get.mockReset().mockResolvedValue({ installed: true, accountId: "123" });
  sync.mockReset().mockResolvedValue({ pushed: 2, removed: 0, skipped: 0, error: null });
});

describe("runMerchantDaily", () => {
  it("syncs once per window, however often the site refreshes", async () => {
    await expect(runMerchantDaily()).resolves.toBe("2 pushed, 0 removed");
    await expect(runMerchantDaily()).resolves.toBe("not due");
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it("takes no lease while the plugin is not connected", async () => {
    get.mockResolvedValue({ installed: false, accountId: null });
    await expect(runMerchantDaily()).resolves.toBe("off");
    expect(acquire).not.toHaveBeenCalled();
  });

  it("never throws into the page refresh", async () => {
    get.mockRejectedValue(new Error("no database"));
    await expect(runMerchantDaily()).resolves.toBe("failed");
    expect(sync).not.toHaveBeenCalled();
  });
});

describe("robots.txt", () => {
  it("lets crawlers fetch the product images but no other files", async () => {
    const text = await robots(new Request("https://tiffingrab.ca/robots.txt", { headers: { host: "tiffingrab.ca" } })).text();
    expect(text.match(/Allow: \/api\/files\/public\/merchant\//g)).toHaveLength(2);
    expect(text).not.toMatch(/Allow: \/api\/files\/(public\/)?\n/);
  });
});
