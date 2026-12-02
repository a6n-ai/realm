import { ValidationError } from "@foundry/commons";
import { BRAND_NAME } from "@/lib/brand";
import type { MerchantProduct } from "./products";

const BASE = "https://merchantapi.googleapis.com";
const LANGUAGE = "en";
const FEED = "CA";
/** Google product category "Prepared foods". */
const CATEGORY = "5814";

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

export function merchantApi(token: string, fetchImpl: typeof fetch = fetch) {
  async function call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown, accept?: (status: number, message: string) => boolean): Promise<T> {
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
        displayName: `${BRAND_NAME} trial tiffins`,
        primaryProductDataSource: { contentLanguage: LANGUAGE, feedLabel: FEED, countries: [FEED] },
      });
      return created.name;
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
          imageLink: p.imageLink,
          availability: "IN_STOCK",
          condition: "NEW",
          price: { amountMicros: p.priceMicros, currencyCode: p.currency },
          brand: BRAND_NAME,
          identifierExists: false,
          googleProductCategory: CATEGORY,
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
