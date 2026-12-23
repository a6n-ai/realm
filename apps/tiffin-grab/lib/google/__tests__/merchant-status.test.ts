import { describe, expect, it, vi } from "vitest";
import { merchantStatus, publishableOrigin } from "../merchant/status";
import type { SyncDeps } from "../merchant/sync";

const cfg = { installed: true, accountId: "123", dataSource: "accounts/123/dataSources/9" };
const product = (offerId: string, status: Record<string, unknown>, dataSource = cfg.dataSource) => ({
  offerId,
  dataSource,
  productAttributes: { title: offerId.toUpperCase() },
  productStatus: status,
});
const api = {
  homepage: vi.fn(async () => ({ claimed: false, uri: "https://tiffingrab.ca" })),
  listProducts: vi.fn(async () => [
    product("a", { destinationStatuses: [{ approvedCountries: ["CA"] }] }),
    product("b", {
      destinationStatuses: [{ approvedCountries: [], disapprovedCountries: ["CA"] }],
      itemLevelIssues: [{ description: "Mismatched price", detail: "Differs", documentation: "https://support.google.com/x" }],
    }),
    product("c", {}),
    product("other", {}, "accounts/123/dataSources/1"),
  ]),
  listIssues: vi.fn(async () => [{ title: "Add a return policy", severity: "ERROR", detail: "d", documentationUri: "https://support.google.com/y" }]),
};
const deps = (patch: Record<string, unknown> = {}, token: string | null = "tok") =>
  ({ merchant: { get: async () => ({ ...cfg, ...patch }) }, token: async () => token, api: () => api }) as unknown as SyncDeps;

describe("merchantStatus", () => {
  it("reports each of our products as Google sees it", async () => {
    const status = await merchantStatus(deps());
    expect(status?.error).toBeNull();
    expect(status?.homepage).toEqual({ claimed: false, uri: "https://tiffingrab.ca" });
    expect(status?.products.map((p) => [p.offerId, p.state])).toEqual([["a", "approved"], ["b", "disapproved"], ["c", "pending"]]);
    expect(status?.products[1].issues).toEqual([{ title: "Mismatched price", detail: "Differs", url: "https://support.google.com/x" }]);
    expect(status?.issues).toEqual([{ title: "Add a return policy", detail: "d", url: "https://support.google.com/y" }]);
  });

  it("reports an issue once per product, however many destinations and countries Google repeats it for", async () => {
    const dup = { description: "Missing product image", detail: "Add an image", documentation: "https://support.google.com/i" };
    api.listProducts.mockResolvedValueOnce([product("a", { itemLevelIssues: [dup, dup, dup, { ...dup }] })]);
    expect((await merchantStatus(deps()))?.products[0].issues).toEqual([{ title: "Missing product image", detail: "Add an image", url: "https://support.google.com/i" }]);
  });

  it("leaves an account issue out of the products it also blocks, and says they are blocked", async () => {
    api.listIssues.mockResolvedValueOnce([{ title: "Misrepresentation", severity: "CRITICAL", detail: "d", documentationUri: "https://support.google.com/m" }]);
    api.listProducts.mockResolvedValueOnce([
      product("a", { itemLevelIssues: [{ description: "Misrepresentation", detail: "d" }, { description: "Missing product image", detail: "i" }] }),
      product("b", { itemLevelIssues: [{ description: "Missing product image", detail: "i" }] }),
    ]);
    const status = await merchantStatus(deps());
    expect(status?.products.map((p) => [p.offerId, p.blockedByAccount, p.issues.map((i) => i.title)])).toEqual([
      ["a", true, ["Missing product image"]],
      ["b", false, ["Missing product image"]],
    ]);
  });

  it("is null while not connected", async () => {
    await expect(merchantStatus(deps({ accountId: null }))).resolves.toBeNull();
  });

  it("returns the reason instead of throwing", async () => {
    await expect(merchantStatus(deps({}, null))).resolves.toMatchObject({ error: "Connect Google first", products: [] });
  });

  it("drops a documentation link that is not https", async () => {
    api.listIssues.mockResolvedValueOnce([{ title: "x", severity: "ERROR", detail: "d", documentationUri: "javascript:alert(1)" }]);
    expect((await merchantStatus(deps()))?.issues[0].url).toBeNull();
  });
});

describe("publishableOrigin", () => {
  it.each([
    ["https://tiffingrab.ca", true],
    ["http://localhost:3010", false],
    ["https://localhost:3000", false],
    ["http://tiffingrab.ca", false],
    ["https://127.0.0.1", false],
  ])("%s: %s", (origin, ok) => {
    expect(publishableOrigin(origin)).toBe(ok);
  });
});
