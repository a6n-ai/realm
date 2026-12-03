import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { createMerchantSlice } from "../merchant/connection";
import type { ListingDetails } from "../merchant/details";
import { clearSyncLog, connectMerchant, disconnectMerchant, removeAllProducts, syncMerchant, type SyncDeps } from "../merchant/sync";

const size = (key: string) => ({
  publicId: key, key, name: "Trial", description: null, planKey: "veg", basePrice: 14, discountType: "none", discountValue: 0,
  trial: true, custom: false, priceable: true, components: ["Dal"], kcalMin: 600, kcalMax: 800, servesWeekends: false,
});
const catalogOf = (...keys: string[]) =>
  ({ plans: [{ key: "veg", name: "Veg", description: null, planType: "tiffin" }], mealSizes: keys.map(size) }) as unknown as CatalogSnapshot;

const api = {
  registerGcp: vi.fn(),
  createDataSource: vi.fn(),
  insert: vi.fn(),
  remove: vi.fn(),
  listProducts: vi.fn(),
  listIssues: vi.fn(),
  homepage: vi.fn(),
  claimHomepage: vi.fn(),
  updateHomepage: vi.fn(),
  updateBusinessInfo: vi.fn(),
  returnPolicies: vi.fn(),
  createReturnPolicy: vi.fn(),
  deleteReturnPolicy: vi.fn(),
  shippingSettings: vi.fn(),
  insertShipping: vi.fn(),
  dataSourceExists: vi.fn(),
};
let blob: Record<string, unknown>;
const store = {
  get: async () => structuredClone(blob),
  set: async (next: Record<string, unknown>) => {
    blob = next;
  },
};
const slice = createMerchantSlice({ store });
let catalog: CatalogSnapshot;
let details: Record<string, ListingDetails> = {};
let images: Record<string, string> = {};
let maxDays: number | null;
let busy = false;
const released = vi.fn();
const deps: SyncDeps = {
  merchant: slice,
  lock: async () => (busy ? null : async () => void released()),
  canPublish: () => true,
  token: vi.fn(async () => "tok" as string | null),
  load: vi.fn(async () => ({ catalog, trial: { maxDays, weekdays: ["mon"] }, currency: "CAD", origin: "https://tiffingrab.ca", details, images })),
  api: () => api,
};
const connected = {
  installed: true,
  accountId: "123",
  dataSource: "accounts/123/dataSources/9",
};
// The photos come from the meal sizes themselves, not from the Merchant settings.
const PHOTOS = { a: "/api/files/public/merchant/a/a.webp", b: "/api/files/public/merchant/b/b.webp" };

beforeEach(async () => {
  blob = {};
  catalog = catalogOf("a", "b");
  details = {};
  images = { ...PHOTOS };
  maxDays = 3;
  busy = false;
  released.mockClear();
  deps.canPublish = () => true;
  Object.values(api).forEach((f) => f.mockReset());
  api.createDataSource.mockResolvedValue("accounts/123/dataSources/9");
  api.dataSourceExists.mockResolvedValue(true);
  vi.mocked(deps.token).mockClear().mockResolvedValue("tok");
  await slice.update(connected);
});

const offerIds = () => api.insert.mock.calls.map((c) => c[2].offerId);

describe("syncMerchant", () => {
  it("pushes the listed sizes and remembers them", async () => {
    await expect(syncMerchant(deps)).resolves.toMatchObject({ pushed: 2, removed: 0, error: null });
    expect(offerIds()).toEqual(["a", "b"]);
    const cfg = await slice.get();
    expect(cfg.pushed).toEqual(["a", "b"]);
    expect(cfg.lastSyncAt).toEqual(expect.any(Number));
    expect(cfg.lastError).toBeNull();
  });

  it("deletes a size that is no longer offered", async () => {
    await syncMerchant(deps);
    catalog = catalogOf("a");
    await expect(syncMerchant(deps)).resolves.toMatchObject({ pushed: 1, removed: 1 });
    expect(api.remove).toHaveBeenCalledWith("123", "accounts/123/dataSources/9", "b");
    expect((await slice.get()).pushed).toEqual(["a"]);
  });

  it("deletes everything when trials are turned off", async () => {
    await syncMerchant(deps);
    maxDays = null;
    await syncMerchant(deps);
    expect(api.remove).toHaveBeenCalledTimes(2);
    expect((await slice.get()).pushed).toEqual([]);
  });

  it("deletes nothing when the catalog cannot be loaded", async () => {
    await syncMerchant(deps);
    vi.mocked(deps.load).mockRejectedValueOnce(new Error("no database"));
    await expect(syncMerchant(deps)).resolves.toMatchObject({ error: "no database" });
    expect(api.remove).not.toHaveBeenCalled();
    expect((await slice.get()).pushed).toEqual(["a", "b"]);
  });

  it("keeps tracking a product whose insert or delete failed", async () => {
    await syncMerchant(deps);
    catalog = catalogOf("a");
    api.insert.mockRejectedValueOnce(new Error("insert refused"));
    api.remove.mockRejectedValueOnce(new Error("delete refused"));
    await expect(syncMerchant(deps)).resolves.toMatchObject({ pushed: 0, removed: 0, error: "insert refused" });
    expect((await slice.get()).pushed).toEqual(["a", "b"]);
  });

  it("does not track a product Google never accepted", async () => {
    api.insert.mockRejectedValueOnce(new Error("refused"));
    await syncMerchant(deps);
    expect((await slice.get()).pushed).toEqual(["b"]);
  });

  it("lists a size without an image, and adds the image at the next sync", async () => {
    images = { a: PHOTOS.a };
    await syncMerchant(deps);
    expect(api.insert).toHaveBeenCalledWith("123", "accounts/123/dataSources/9", expect.objectContaining({ offerId: "b", imageLink: null }));
    expect((await slice.get()).pushed).toEqual(["a", "b"]);
  });

  it("sends the photo each meal size carries", async () => {
    await syncMerchant(deps);
    expect(api.insert).toHaveBeenCalledWith("123", "accounts/123/dataSources/9", expect.objectContaining({ offerId: "a", imageLink: "https://tiffingrab.ca/api/files/public/merchant/a/a.webp" }));
  });

  it("pushes the attributes saved on a meal size", async () => {
    details = { a: { title: "My title", brand: "Acme" } };
    await syncMerchant(deps);
    expect(api.insert).toHaveBeenCalledWith("123", "accounts/123/dataSources/9", expect.objectContaining({ offerId: "a", title: "My title", brand: "Acme" }));
  });

  it("replaces a data source Google no longer has, and pushes into the new one", async () => {
    api.dataSourceExists.mockResolvedValue(false);
    api.createDataSource.mockResolvedValue("accounts/123/dataSources/10");
    await expect(syncMerchant(deps)).resolves.toMatchObject({ pushed: 2, error: null });
    expect(api.insert).toHaveBeenCalledWith("123", "accounts/123/dataSources/10", expect.anything());
    expect(await slice.get()).toMatchObject({ dataSource: "accounts/123/dataSources/10", pushed: ["a", "b"] });
  });

  it("does not delete the lost data source's products one by one: they went with it", async () => {
    await slice.update({ pushed: ["a", "b", "gone"] });
    api.dataSourceExists.mockResolvedValue(false);
    api.createDataSource.mockResolvedValue("accounts/123/dataSources/10");
    await syncMerchant(deps);
    expect(api.remove).not.toHaveBeenCalled();
    expect((await slice.get()).pushed).toEqual(["a", "b"]);
  });

  it("keeps a data source Google still has", async () => {
    await syncMerchant(deps);
    expect(api.createDataSource).not.toHaveBeenCalled();
  });

  it("calls nothing while uninstalled", async () => {
    await slice.update({ installed: false });
    await syncMerchant(deps);
    expect(deps.token).not.toHaveBeenCalled();
    expect(api.insert).not.toHaveBeenCalled();
  });

  it("says so when Google is not connected", async () => {
    vi.mocked(deps.token).mockResolvedValue(null);
    await expect(syncMerchant(deps)).resolves.toMatchObject({ error: "Connect Google first" });
    expect(api.insert).not.toHaveBeenCalled();
  });
});

describe("sync log", () => {
  const texts = async () => (await slice.get()).syncLog.map((l) => l.text);

  it("records what it did, in order, and ends with the totals", async () => {
    await syncMerchant(deps);
    const log = await texts();
    expect(log[0]).toBe("Checking the Google data source");
    expect(log).toContain("Sent Trial (Veg), 1 tiffin (1/2)".replace("1 tiffin", "1 meal").replace("Trial (Veg), 1 meal", "Trial tiffin: Trial (Veg), 1 meal"));
    expect(log.at(-1)).toBe("Done: 2 sent, 0 removed");
    expect((await slice.get()).syncStartedAt).toBeNull();
  });

  it("says it is running while it works, so the page can show progress", async () => {
    const seen: { startedAt: number | null; lines: number }[] = [];
    api.insert.mockImplementation(async () => {
      const cfg = await slice.get();
      seen.push({ startedAt: cfg.syncStartedAt, lines: cfg.syncLog.length });
    });
    await syncMerchant(deps);
    expect(seen).toHaveLength(2);
    expect(seen.every((s) => s.startedAt !== null)).toBe(true);
    expect(seen[1].lines).toBeGreaterThan(seen[0].lines);
  });

  it("logs a product Google refused and still finishes", async () => {
    api.insert.mockRejectedValueOnce(new Error("insert refused"));
    await syncMerchant(deps);
    const log = await texts();
    expect(log.some((t) => t.startsWith("Failed") && t.includes("insert refused"))).toBe(true);
    expect(log.at(-1)).toBe("Done: 1 sent, 0 removed, with errors");
    expect((await slice.get()).syncStartedAt).toBeNull();
  });

  it("logs the reason it stopped, and is no longer running", async () => {
    deps.canPublish = () => false;
    await syncMerchant(deps);
    expect((await texts()).at(-1)).toMatch(/^Stopped: Only the live site/);
    expect((await slice.get()).syncStartedAt).toBeNull();
  });

  it("leaves the last log alone when another run holds the lock", async () => {
    await slice.update({ syncLog: [{ at: 1, text: "earlier run" }] });
    busy = true;
    await syncMerchant(deps);
    expect(await texts()).toEqual(["earlier run"]);
  });

  it("logs a lost data source being replaced", async () => {
    api.dataSourceExists.mockResolvedValue(false);
    api.createDataSource.mockResolvedValue("accounts/123/dataSources/10");
    await syncMerchant(deps);
    expect(await texts()).toContain("The data source was gone from Google, so a new one was made");
  });
});

describe("time budget", () => {
  it("stops and says so when the run takes too long, keeping what was pushed", async () => {
    let clock = 0;
    deps.now = () => clock;
    api.insert.mockImplementation(async () => {
      clock += 70_000;
    });
    await expect(syncMerchant(deps)).resolves.toMatchObject({ pushed: 1, error: "Stopped after 60 seconds. The rest goes at the next sync." });
    expect(api.insert).toHaveBeenCalledTimes(1);
    expect((await slice.get()).pushed).toEqual(["a"]);
    expect((await slice.get()).lastError).toContain("Stopped after 60 seconds");
    deps.now = undefined;
  });
});

describe("connectMerchant", () => {
  it("does not install the plugin, and asks for it first", async () => {
    await slice.update({ installed: false });
    await expect(connectMerchant(deps, { accountId: "123", developerEmail: "dev@example.com" })).rejects.toThrow("Install Google Merchant Center first");
    expect(api.registerGcp).not.toHaveBeenCalled();
  });

  it("registers the project, creates a data source and stores the account", async () => {
    await slice.update({ accountId: null, dataSource: null });
    await connectMerchant(deps, { accountId: "123", developerEmail: "dev@example.com" });
    expect(api.registerGcp).toHaveBeenCalledWith("123", "dev@example.com");
    expect(await slice.get()).toMatchObject({ accountId: "123", dataSource: "accounts/123/dataSources/9" });
  });

  it("keeps the data source when reconnecting the same account", async () => {
    await connectMerchant(deps, { accountId: "123", developerEmail: "dev@example.com" });
    expect(api.createDataSource).not.toHaveBeenCalled();
  });

  it("makes a new data source when reconnecting finds the saved one gone from Google", async () => {
    await syncMerchant(deps);
    api.dataSourceExists.mockResolvedValue(false);
    api.createDataSource.mockResolvedValue("accounts/123/dataSources/10");
    await connectMerchant(deps, { accountId: "123", developerEmail: "dev@example.com" });
    expect(await slice.get()).toMatchObject({ accountId: "123", dataSource: "accounts/123/dataSources/10", pushed: [] });
  });

  it("forgets the old account's products when the account changes", async () => {
    await syncMerchant(deps);
    api.createDataSource.mockResolvedValue("accounts/456/dataSources/1");
    await connectMerchant(deps, { accountId: "456", developerEmail: "dev@example.com" });
    expect(await slice.get()).toMatchObject({ accountId: "456", dataSource: "accounts/456/dataSources/1", pushed: [] });
  });

  it.each([
    ["a non-numeric account", { accountId: "abc", developerEmail: "dev@example.com" }, "account ID"],
    ["a bad email", { accountId: "123", developerEmail: "nope" }, "email"],
  ])("refuses %s", async (_name, input, message) => {
    await expect(connectMerchant(deps, input)).rejects.toThrow(message);
    expect(api.registerGcp).not.toHaveBeenCalled();
  });
});

describe("removeAllProducts", () => {
  it("deletes every tracked product", async () => {
    await syncMerchant(deps);
    await removeAllProducts(deps);
    expect(api.remove).toHaveBeenCalledTimes(2);
    expect((await slice.get()).pushed).toEqual([]);
  });
});

describe("one run at a time", () => {
  it("does nothing while another run holds the lock", async () => {
    busy = true;
    await expect(syncMerchant(deps)).resolves.toMatchObject({ error: "A sync is already running. Try again in a few minutes." });
    expect(api.insert).not.toHaveBeenCalled();
    expect((await slice.get()).lastError).toBeNull();
    await expect(connectMerchant(deps, { accountId: "123", developerEmail: "dev@example.com" })).rejects.toThrow("already running");
    await expect(removeAllProducts(deps)).rejects.toThrow("already running");
  });

  it("releases the lock, also after a failure", async () => {
    await syncMerchant(deps);
    vi.mocked(deps.load).mockRejectedValueOnce(new Error("no database"));
    await syncMerchant(deps);
    expect(released).toHaveBeenCalledTimes(2);
  });

  it("does not write its product list over an account that changed meanwhile", async () => {
    api.insert.mockImplementationOnce(async () => slice.update({ accountId: "999", dataSource: "accounts/999/dataSources/1", pushed: [] }));
    await syncMerchant(deps);
    expect((await slice.get()).pushed).toEqual([]);
  });
});

describe("publishing from the live site only", () => {
  const refusal = "Only the live site can send products to Google.";

  it("refuses to sync or connect elsewhere, and calls nothing", async () => {
    deps.canPublish = () => false;
    await expect(syncMerchant(deps)).resolves.toMatchObject({ error: refusal });
    await expect(connectMerchant(deps, { accountId: "123", developerEmail: "dev@example.com" })).rejects.toThrow(refusal);
    expect(deps.token).not.toHaveBeenCalled();
  });
});

describe("currency", () => {
  it("refuses to list prices in a currency the Canadian feed cannot take", async () => {
    vi.mocked(deps.load).mockResolvedValueOnce({ catalog, trial: { maxDays: 3, weekdays: ["mon"] }, currency: "USD", origin: "https://tiffingrab.ca", details: {}, images: {} });
    await expect(syncMerchant(deps)).resolves.toMatchObject({ error: "The Canadian listing needs prices in CAD, not USD" });
    expect(api.insert).not.toHaveBeenCalled();
  });
});

describe("disconnectMerchant", () => {
  it("removes the products and forgets the account", async () => {
    await syncMerchant(deps);
    await disconnectMerchant(deps);
    expect(api.remove).toHaveBeenCalledTimes(2);
    expect(await slice.get()).toMatchObject({ accountId: null, dataSource: null, pushed: [], lastSyncAt: null });
  });

  it("stays connected while a product could not be removed", async () => {
    await syncMerchant(deps);
    api.remove.mockRejectedValueOnce(new Error("refused"));
    await expect(disconnectMerchant(deps)).rejects.toThrow("1 product could not be removed");
    expect(await slice.get()).toMatchObject({ accountId: "123", pushed: ["a"] });
  });
});

describe("clearSyncLog", () => {
  it("empties the log", async () => {
    await slice.update({ syncLog: [{ at: 1, text: "Sent A (1/2)" }] });
    await clearSyncLog(deps);
    expect((await slice.get()).syncLog).toEqual([]);
  });

  it("refuses while a sync is running, so its progress is not wiped", async () => {
    await slice.update({ syncLog: [{ at: 1, text: "Sent A (1/2)" }], syncStartedAt: Date.now() });
    await expect(clearSyncLog(deps)).rejects.toThrow("running");
    expect((await slice.get()).syncLog).toHaveLength(1);
  });

  it("clears a log whose sync was cut off long ago", async () => {
    await slice.update({ syncLog: [{ at: 1, text: "x" }], syncStartedAt: Date.now() - 10 * 60_000 });
    await clearSyncLog(deps);
    expect((await slice.get()).syncLog).toEqual([]);
    expect((await slice.get()).syncStartedAt).toBeNull();
  });
});
