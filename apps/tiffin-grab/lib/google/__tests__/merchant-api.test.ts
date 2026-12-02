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

describe("buildProducts", () => {
  it("lists one trial tiffin per TiffinGrab trial size, at the price a customer pays for one", () => {
    expect(build().items).toEqual([
      {
        offerId: "veg_trial",
        title: "Trial tiffin: Trial Meal (Veg), 1 meal",
        description: "One trial tiffin: Sabzi, Daal, Rice. 650 to 900 kcal.",
        link: "https://tiffingrab.ca/pricing",
        imageLink: "https://tiffingrab.ca/api/files/merchant/a.jpg",
        priceMicros: "12600000",
        currency: "CAD",
        shippingMicros: "0",
      },
    ]);
  });

  it("lists every plan meal size at its per-tiffin rate, trials on or off", () => {
    const images = { veg_regular: "/api/files/public/merchant/r.jpg" };
    const expected = {
      offerId: "veg_regular",
      title: "Trial Meal (Veg), 1 tiffin",
      description: "One tiffin: Sabzi, Daal, Rice. 650 to 900 kcal.",
      link: "https://tiffingrab.ca/pricing",
      imageLink: "https://tiffingrab.ca/api/files/public/merchant/r.jpg",
      priceMicros: "14000000",
      currency: "CAD",
      shippingMicros: "0",
    };
    expect(build({ images }).items).toEqual([expected]);
    expect(build({ images, trial: { maxDays: null, weekdays: [] } }).items).toEqual([expected]);
  });
  it("skips a size without an image and says so", () => {
    expect(build().skipped).toEqual([
      { key: "veg_no_image", name: "Trial Meal (Veg)", reason: "No image" },
      { key: "veg_regular", name: "Trial Meal (Veg)", reason: "No image" },
    ]);
  });
  it("never lists a custom size or a HealthGrab plan", () => {
    const keys = [...build({ images: { veg_custom: "/x.jpg", health_trial: "/h.jpg" } }).items.map((i) => i.offerId)];
    expect(keys).not.toContain("veg_custom");
    expect(keys).not.toContain("health_trial");
  });

  it("leaves out a size no trial day can send", () => {
    const keys = [...build().items.map((i) => i.offerId), ...build().skipped.map((s) => s.key)];
    expect(keys).not.toContain("veg_never_sent");
  });

  it("says what delivery costs, as the checkout would charge it", () => {
    const charged = { ...catalog, deliveryCharges: { baseCharge: 2.5, deliveryStrategies: [] } } as unknown as CatalogSnapshot;
    expect(build({ catalog: charged }).items[0].shippingMicros).toBe("2500000");
  });

  it("lists no trial size while trials are off", () => {
    expect(build({ trial: { maxDays: null, weekdays: [] } })).toEqual({
      items: [],
      skipped: [{ key: "veg_regular", name: "Trial Meal (Veg)", reason: "No image" }],
    });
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
        brand: "Tiffin Grab",
        identifierExists: false,
        googleProductCategory: "5814",
        shipping: [{ country: "CA", price: { amountMicros: "0", currencyCode: "CAD" } }],
      },
    });
  });

  it("creates the Canadian data source and returns its name", async () => {
    const f = respond({ name: "accounts/123/dataSources/9" });
    await expect(api(f).createDataSource("123")).resolves.toBe("accounts/123/dataSources/9");
    expect(JSON.parse(f.mock.calls[0][1].body as string).primaryProductDataSource).toEqual({ contentLanguage: "en", feedLabel: "CA", countries: ["CA"] });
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
