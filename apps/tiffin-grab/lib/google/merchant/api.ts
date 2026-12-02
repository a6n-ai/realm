import { ValidationError } from "@foundry/commons";
import { BRAND_NAME } from "@/lib/brand";
import type { MerchantProduct } from "./products";

const BASE = "https://merchantapi.googleapis.com";
const LANGUAGE = "en";
const FEED = "CA";

export const productInputId = (offerId: string) => Buffer.from(`${LANGUAGE}~${FEED}~${offerId}`).toString("base64url");

export type GoogleProduct = {
  offerId: string;
  dataSource?: string;
  productAttributes?: { title?: string };
  productStatus?: {
    destinationStatuses?: { approvedCountries?: string[]; disapprovedCountries?: string[] }[];
    itemLevelIssues?: { description?: string; detail?: string; documentation?: string }[];
  };
};
export type GoogleIssue = { title?: string; severity?: string; detail?: string; documentationUri?: string };
export type Homepage = { claimed?: boolean; uri?: string };
export type ReturnPolicy = { name?: string; label?: string; countries?: string[]; returnPolicyUri?: string; policy?: { type?: string; days?: string } };
export type ShippingSettings = { etag?: string; services?: { serviceName?: string; deliveryCountries?: string[]; active?: boolean }[] };

export function merchantApi(token: string, fetchImpl: typeof fetch = fetch) {
  async function call<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown, accept?: (status: number, message: string) => boolean): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(`${BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ValidationError("Could not reach Google. Try again.");
    }
    const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    const message = json?.error?.message ?? `HTTP ${res.status}`;
    if (!res.ok && !accept?.(res.status, message)) throw new ValidationError(`Google Merchant refused the request: ${message}`);
    return json as T;
  }

  const source = (dataSource: string) => `dataSource=${encodeURIComponent(dataSource)}`;

  return {
    async registerGcp(account: string, developerEmail: string): Promise<void> {
      // Registered already: fine. If it is another account's registration, the next call fails with Google's reason.
      await call("POST", `/accounts/v1/accounts/${account}/developerRegistration:registerGcp`, { developerEmail }, (status, m) =>
        status === 409 || m.includes("ALREADY_REGISTERED"),
      );
    },
    async createDataSource(account: string): Promise<string> {
      const created = await call<{ name: string }>("POST", `/datasources/v1/accounts/${account}/dataSources`, {
        displayName: `${BRAND_NAME} tiffins`,
        primaryProductDataSource: { contentLanguage: LANGUAGE, feedLabel: FEED, countries: [FEED] },
      });
      return created.name;
    },
    /** False when Google no longer has it, for example after someone deleted it in Merchant Center. */
    async dataSourceExists(name: string): Promise<boolean> {
      const res = await call<{ name?: string }>("GET", `/datasources/v1/${name}`, undefined, (status) => status === 404);
      return Boolean(res?.name);
    },
    /** Inserting the same offerId again replaces it, and restarts Google's 30 day expiry. */
    async insert(account: string, dataSource: string, p: MerchantProduct): Promise<void> {
      await call("POST", `/products/v1/accounts/${account}/productInputs:insert?${source(dataSource)}`, {
        offerId: p.offerId,
        contentLanguage: LANGUAGE,
        feedLabel: FEED,
        productAttributes: {
          title: p.title,
          description: p.description,
          link: p.link,
          ...(p.imageLink ? { imageLink: p.imageLink } : {}),
          availability: "IN_STOCK",
          condition: "NEW",
          price: { amountMicros: p.priceMicros, currencyCode: p.currency },
          brand: p.brand,
          identifierExists: false,
          googleProductCategory: p.googleCategory,
          productTypes: [p.productType],
          shipping: [{ country: FEED, price: { amountMicros: p.shippingMicros, currencyCode: p.currency } }],
        },
      });
    },
    /** Every processed product in the account, with Google's verdict on each. */
    async listProducts(account: string): Promise<GoogleProduct[]> {
      const all: GoogleProduct[] = [];
      let page = "";
      // shortcut: 20 pages (5,000 products) at most; this feed holds a handful.
      for (let i = 0; i < 20; i++) {
        const body = await call<{ products?: GoogleProduct[]; nextPageToken?: string }>("GET", `/products/v1/accounts/${account}/products?pageSize=250${page}`);
        all.push(...(body.products ?? []));
        if (!body.nextPageToken) break;
        page = `&pageToken=${encodeURIComponent(body.nextPageToken)}`;
      }
      return all;
    },
    async listIssues(account: string): Promise<GoogleIssue[]> {
      return (await call<{ accountIssues?: GoogleIssue[] }>("GET", `/accounts/v1/accounts/${account}/issues`)).accountIssues ?? [];
    },
    homepage: (account: string) => call<Homepage>("GET", `/accounts/v1/accounts/${account}/homepage`),
    async updateHomepage(account: string, uri: string): Promise<void> {
      await call("PATCH", `/accounts/v1/accounts/${account}/homepage?updateMask=uri`, { uri });
    },
    /** `mask` names the parts of `info` being changed; anything it leaves out stays as it is. */
    async updateBusinessInfo(account: string, info: unknown, mask: string): Promise<void> {
      await call("PATCH", `/accounts/v1/accounts/${account}/businessInfo?updateMask=${encodeURIComponent(mask)}`, info);
    },
    async returnPolicies(account: string): Promise<ReturnPolicy[]> {
      return (await call<{ onlineReturnPolicies?: ReturnPolicy[] }>("GET", `/accounts/v1/accounts/${account}/onlineReturnPolicies`)).onlineReturnPolicies ?? [];
    },
    async createReturnPolicy(account: string, policy: unknown): Promise<void> {
      await call("POST", `/accounts/v1/accounts/${account}/onlineReturnPolicies`, policy);
    },
    /** A policy that is already gone counts as deleted. */
    async deleteReturnPolicy(name: string): Promise<void> {
      await call("DELETE", `/accounts/v1/${name}`, undefined, (status) => status === 404);
    },
    shippingSettings: (account: string) => call<ShippingSettings>("GET", `/accounts/v1/accounts/${account}/shippingSettings`),
    /** Replaces the account's whole shipping setup; `settings.etag` makes Google refuse if it changed since it was read. */
    async insertShipping(account: string, settings: unknown): Promise<void> {
      await call("POST", `/accounts/v1/accounts/${account}/shippingSettings:insert`, settings);
    },
    /** Links the verified website to this account. */
    async claimHomepage(account: string): Promise<void> {
      await call("POST", `/accounts/v1/accounts/${account}/homepage:claim`, {});
    },
    async remove(account: string, dataSource: string, offerId: string): Promise<void> {
      await call(
        "DELETE",
        `/products/v1/accounts/${account}/productInputs/${productInputId(offerId)}?${source(dataSource)}`,
        undefined,
        (status) => status === 404,
      );
    },
  };
}
export type MerchantApi = ReturnType<typeof merchantApi>;
