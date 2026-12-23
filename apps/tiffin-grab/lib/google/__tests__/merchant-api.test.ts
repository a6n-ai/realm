import { describe, expect, it, vi } from "vitest";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { merchantApi, productInputId } from "../merchant/api";
import { buildProducts } from "../merchant/products";

const size = (key: string, planKey: string, patch: Record<string, unknown> = {}) => ({
  publicId: `msz_${key}`,
  key,
  name: "Trial Meal",
  description: null,
  planKey,
  basePrice: 14,
  discountType: "none",
  discountValue: 0,
  trial: true,
  custom: false,
  priceable: true,
  components: ["Sabzi", "Daal", "Rice"],
  kcalMin: 650,
  kcalMax: 900,
  servesWeekends: false,
  ...patch,
});

const catalog = {
  plans: [
    { key: "veg", name: "Veg", description: null, planType: "tiffin" },
    { key: "healthy", name: "Healthy", description: null, planType: "healthy" },
  ],
  mealSizes: [
    size("veg_trial", "veg", { discountType: "percent", discountValue: 10 }),
    size("veg_no_image", "veg"),
    size("veg_regular", "veg", { trial: false }),
    size("veg_custom", "veg", { custom: true }),
    size("health_trial", "healthy"),
    size("veg_never_sent", "veg", { allowedDays: ["sat"] }),
  ],
} as unknown as CatalogSnapshot;

const build = (patch: Partial<Parameters<typeof buildProducts>[0]> = {}) =>
  buildProducts({
    catalog,
    trial: { maxDays: 3, weekdays: ["mon"] },
    currency: "CAD",
    origin: "https://tiffingrab.ca",
    images: { veg_trial: "/api/files/merchant/a.jpg", health_trial: "/api/files/merchant/h.jpg" },
    ...patch,
  });

const defaults = { brand: "TiffinGrab", googleCategory: "5814", productType: "Veg", currency: "CAD", shippingMicros: "0" };
describe("buildProducts", () => {
  it("lists one trial tiffin per TiffinGrab trial size, at the price a customer pays for one", () => {
    expect(build({ images: { veg_trial: "/api/files/merchant/a.jpg" } }).items.slice(0, 1)).toEqual([
      {
        ...defaults,
        offerId: "veg_trial",
        link: "https://tiffingrab.ca/pricing/veg_trial",
        title: "Trial tiffin: Trial Meal (Veg), 1 meal",
        description: "One trial tiffin: Sabzi, Daal, Rice. 650 to 900 kcal.",
        imageLink: "https://tiffingrab.ca/api/files/merchant/a.jpg",
        priceMicros: "12600000",
      },
    ]);
  });
  it("lists every plan meal size at its per-tiffin rate, trials on or off", () => {
    const images = { veg_regular: "/api/files/public/merchant/r.jpg" };
    const expected = {
      ...defaults,
      offerId: "veg_regular",
      link: "https://tiffingrab.ca/pricing/veg_regular",
      title: "Trial Meal (Veg), 1 tiffin",
      description: "One tiffin: Sabzi, Daal, Rice. 650 to 900 kcal.",
      imageLink: "https://tiffingrab.ca/api/files/public/merchant/r.jpg",
      priceMicros: "14000000",
    };
    expect(build({ images }).items.find((i) => i.offerId === "veg_regular")).toEqual(expected);
    expect(build({ images, trial: { maxDays: null, weekdays: [] } }).items).toEqual([expected]);
  });
  it("lists a size that has no image yet, without one, so it can be added later", () => {
    expect(build().items.find((i) => i.offerId === "veg_no_image")).toMatchObject({ imageLink: null, priceMicros: "14000000" });
  });
  it("never lists a custom size or a HealthGrab plan", () => {
    const keys = build({ images: { veg_custom: "/x.jpg", health_trial: "/h.jpg" } }).items.map((i) => i.offerId);
    expect(keys).not.toContain("veg_custom");
    expect(keys).not.toContain("health_trial");
  });
  it("leaves out a trial size no trial day can send", () => {
    expect(build().items.map((i) => i.offerId)).not.toContain("veg_never_sent");
  });
  it("says what delivery costs, as the checkout would charge it", () => {
    const charged = { ...catalog, deliveryCharges: { baseCharge: 2.5, deliveryStrategies: [] } } as unknown as CatalogSnapshot;
    expect(build({ catalog: charged }).items[0].shippingMicros).toBe("2500000");
  });
  it("lists no trial size while trials are off", () => {
    expect(build({ trial: { maxDays: null, weekdays: [] } }).items.map((i) => i.offerId)).toEqual(["veg_regular"]);
  });
  it("uses the attributes an admin saved for a size, and keeps the default for the rest", () => {
    const items = build({
      details: {
        veg_trial: { title: "Mine", description: "Desc", link: "https://tiffingrab.ca/pricing#veg", brand: "Acme", productType: "Lunch", googleCategory: "1234" },
        veg_regular: { title: "Only a title" },
      },
    }).items;
    expect(items.find((i) => i.offerId === "veg_trial")).toMatchObject({ title: "Mine", description: "Desc", link: "https://tiffingrab.ca/pricing#veg", brand: "Acme", productType: "Lunch", googleCategory: "1234" });
    expect(items.find((i) => i.offerId === "veg_regular")).toMatchObject({ title: "Only a title", description: "One tiffin: Sabzi, Daal, Rice. 650 to 900 kcal.", brand: "TiffinGrab", googleCategory: "5814" });
  });
  it("never lets saved attributes change the price or delivery", () => {
    const plain = build().items.find((i) => i.offerId === "veg_trial")!;
    const edited = build({ details: { veg_trial: { title: "Mine", priceMicros: "1", shippingMicros: "9" } as never } }).items.find((i) => i.offerId === "veg_trial")!;
    expect([edited.priceMicros, edited.shippingMicros]).toEqual([plain.priceMicros, plain.shippingMicros]);
  });
});
type Call = [string, RequestInit];
const respond = (body: unknown, status = 200) => vi.fn(async (..._call: Call) => Response.json(body, { status }));
const api = (f: ReturnType<typeof respond>) => merchantApi("tok", f as unknown as typeof fetch);
const product = () => build().items[0];

describe("merchantApi", () => {
  it("names a product input as Google documents it", () => {
    expect(Buffer.from("en~US~sku/123").toString("base64url")).toBe("ZW5-VVN-c2t1LzEyMw");
    expect(productInputId("sku/123")).toBe(Buffer.from("en~CA~sku/123").toString("base64url"));
  });

  it("inserts a product into the data source", async () => {
    const f = respond({});
    await api(f).insert("123", "accounts/123/dataSources/9", product());
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://merchantapi.googleapis.com/products/v1/accounts/123/productInputs:insert?dataSource=accounts%2F123%2FdataSources%2F9");
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok" });
    expect(JSON.parse(init.body as string)).toEqual({
      offerId: "veg_trial",
      contentLanguage: "en",
      feedLabel: "CA",
      productAttributes: {
        title: product().title,
        description: product().description,
        link: product().link,
        imageLink: product().imageLink,
        availability: "IN_STOCK",
        condition: "NEW",
        price: { amountMicros: "12600000", currencyCode: "CAD" },
        brand: "TiffinGrab",
        identifierExists: false,
        googleProductCategory: "5814",
        productTypes: ["Veg"],
        shipping: [{ country: "CA", price: { amountMicros: "0", currencyCode: "CAD" } }],
      },
    });
  });

  it("leaves the image out when the size has none yet", async () => {
    const f = respond({});
    await api(f).insert("123", "accounts/123/dataSources/9", { ...product(), imageLink: null });
    expect(JSON.parse(f.mock.calls[0][1].body as string).productAttributes).not.toHaveProperty("imageLink");
  });
  it("creates the Canadian data source and returns its name", async () => {
    const f = respond({ name: "accounts/123/dataSources/9" });
    await expect(api(f).createDataSource("123")).resolves.toBe("accounts/123/dataSources/9");
    expect(JSON.parse(f.mock.calls[0][1].body as string).primaryProductDataSource).toEqual({ contentLanguage: "en", feedLabel: "CA", countries: ["CA"] });
  });

  it("tells whether a data source still exists", async () => {
    const found = respond({ name: "accounts/123/dataSources/9" });
    await expect(api(found).dataSourceExists("accounts/123/dataSources/9")).resolves.toBe(true);
    expect(found.mock.calls[0][0]).toBe("https://merchantapi.googleapis.com/datasources/v1/accounts/123/dataSources/9");
    await expect(api(respond({ error: { message: "not found" } }, 404)).dataSourceExists("accounts/123/dataSources/9")).resolves.toBe(false);
  });
  it("treats a missing product as removed", async () => {
    const f = respond({ error: { message: "not found" } }, 404);
    await expect(api(f).remove("123", "accounts/123/dataSources/9", "x")).resolves.toBeUndefined();
    expect(f.mock.calls[0][1].method).toBe("DELETE");
  });

  it("accepts a project that is already registered", async () => {
    const f = respond({ error: { message: "ALREADY_REGISTERED: project is registered" } }, 409);
    await expect(api(f).registerGcp("123", "dev@example.com")).resolves.toBeUndefined();
  });

  it("accepts a conflict as already registered", async () => {
    const f = respond({ error: { message: "Requested entity already exists", status: "ALREADY_EXISTS" } }, 409);
    await expect(api(f).registerGcp("123", "dev@example.com")).resolves.toBeUndefined();
  });

  it("reads product statuses across pages", async () => {
    const f = vi.fn(async (url: string, _init: RequestInit) =>
      Response.json(url.includes("pageToken=2") ? { products: [{ offerId: "b" }] } : { products: [{ offerId: "a" }], nextPageToken: "2" }),
    );
    const products = await merchantApi("tok", f as unknown as typeof fetch).listProducts("123");
    expect(products.map((p) => p.offerId)).toEqual(["a", "b"]);
    expect(f.mock.calls[0][0]).toBe("https://merchantapi.googleapis.com/products/v1/accounts/123/products?pageSize=250");
    expect(f.mock.calls[0][1].method).toBe("GET");
  });

  it("reads account issues", async () => {
    const f = respond({ accountIssues: [{ title: "Add a return policy" }] });
    await expect(api(f).listIssues("123")).resolves.toEqual([{ title: "Add a return policy" }]);
    expect(f.mock.calls[0][0]).toBe("https://merchantapi.googleapis.com/accounts/v1/accounts/123/issues");
  });

  it("reads and claims the website", async () => {
    const f = respond({ claimed: true, uri: "https://tiffingrab.ca" });
    await expect(api(f).homepage("123")).resolves.toEqual({ claimed: true, uri: "https://tiffingrab.ca" });
    await api(f).claimHomepage("123");
    expect(f.mock.calls[1][0]).toBe("https://merchantapi.googleapis.com/accounts/v1/accounts/123/homepage:claim");
    expect(f.mock.calls[1][1].method).toBe("POST");
  });

  it("passes on Google's reason without the token", async () => {
    const f = respond({ error: { message: "The caller does not have access." } }, 403);
    const error = (await api(f).createDataSource("123").catch((e: Error) => e)) as Error;
    expect(error.message).toBe("Google Merchant refused the request: The caller does not have access.");
  });
});

describe("merchantApi store settings", () => {
  const sent = (f: ReturnType<typeof respond>) => {
    const [url, init] = f.mock.calls[0];
    return { url, method: init.method, body: init.body ? JSON.parse(init.body as string) : undefined };
  };

  it("updates the homepage address, masking only the uri", async () => {
    const f = respond({});
    await api(f).updateHomepage("123", "https://tiffingrab.ca");
    expect(sent(f)).toEqual({ url: "https://merchantapi.googleapis.com/accounts/v1/accounts/123/homepage?updateMask=uri", method: "PATCH", body: { uri: "https://tiffingrab.ca" } });
  });

  it("patches business info with the mask it is given", async () => {
    const f = respond({});
    await api(f).updateBusinessInfo("123", { customerService: { email: "a@b.ca" } }, "customerService");
    expect(sent(f)).toEqual({
      url: "https://merchantapi.googleapis.com/accounts/v1/accounts/123/businessInfo?updateMask=customerService",
      method: "PATCH",
      body: { customerService: { email: "a@b.ca" } },
    });
  });

  it("lists the return policies, none when the account has none", async () => {
    const f = respond({});
    await expect(api(f).returnPolicies("123")).resolves.toEqual([]);
    expect(sent(f).url).toBe("https://merchantapi.googleapis.com/accounts/v1/accounts/123/onlineReturnPolicies");
    const g = respond({ onlineReturnPolicies: [{ name: "accounts/123/onlineReturnPolicies/1", countries: ["CA"] }] });
    await expect(api(g).returnPolicies("123")).resolves.toHaveLength(1);
  });

  it("creates a return policy and deletes one by name, a missing one counting as deleted", async () => {
    const c = respond({});
    await api(c).createReturnPolicy("123", { countries: ["CA"], returnPolicyUri: "https://tiffingrab.ca/refund-policy", policy: { type: "NO_RETURNS" } });
    expect(sent(c)).toMatchObject({ url: "https://merchantapi.googleapis.com/accounts/v1/accounts/123/onlineReturnPolicies", method: "POST" });
    const d = respond({ error: { message: "not found" } }, 404);
    await expect(api(d).deleteReturnPolicy("accounts/123/onlineReturnPolicies/1")).resolves.toBeUndefined();
    expect(sent(d)).toMatchObject({ url: "https://merchantapi.googleapis.com/accounts/v1/accounts/123/onlineReturnPolicies/1", method: "DELETE" });
  });

  it("reads the shipping settings, and replaces them through insert", async () => {
    const g = respond({ etag: "e1", services: [{ serviceName: "Old" }] });
    await expect(api(g).shippingSettings("123")).resolves.toEqual({ etag: "e1", services: [{ serviceName: "Old" }] });
    expect(sent(g).url).toBe("https://merchantapi.googleapis.com/accounts/v1/accounts/123/shippingSettings");
    const i = respond({});
    await api(i).insertShipping("123", { etag: "e1", services: [] });
    expect(sent(i)).toEqual({ url: "https://merchantapi.googleapis.com/accounts/v1/accounts/123/shippingSettings:insert", method: "POST", body: { etag: "e1", services: [] } });
  });
});
