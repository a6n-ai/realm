import { merchantClient, type SyncDeps } from "./sync";

/** A sync from a development host would list products linking to that machine. */
export function publishableOrigin(origin: string): boolean {
  const { protocol, hostname } = new URL(origin);
  return protocol === "https:" && hostname !== "localhost" && !/^[\d.]+$|:/.test(hostname);
}

export type StatusIssue = { title: string; detail: string; url: string | null };
export type ProductState = "approved" | "pending" | "disapproved";
export type MerchantStatus = {
  error: string | null;
  homepage: { claimed: boolean; uri: string | null } | null;
  products: { offerId: string; title: string; state: ProductState; issues: StatusIssue[] }[];
  issues: StatusIssue[];
};

// The link is rendered in the admin: only an https one.
const issue = (title: string | undefined, detail: string | undefined, url: string | undefined): StatusIssue => ({
  title: title ?? "Issue",
  detail: detail ?? "",
  url: url?.startsWith("https://") ? url : null,
});

/** Google's own view of the account and of the products in our data source. Null while not connected; never throws. */
export async function merchantStatus(deps: SyncDeps): Promise<MerchantStatus | null> {
  try {
    const cfg = await deps.merchant.get();
    if (!cfg.installed || !cfg.accountId || !cfg.dataSource) return null;
    const api = await merchantClient(deps);
    const [homepage, products, issues] = await Promise.all([api.homepage(cfg.accountId), api.listProducts(cfg.accountId), api.listIssues(cfg.accountId)]);
    return {
      error: null,
      homepage: { claimed: homepage.claimed === true, uri: homepage.uri ?? null },
      products: products
        .filter((p) => p.dataSource === cfg.dataSource)
        .map((p) => {
          const destinations = p.productStatus?.destinationStatuses ?? [];
          const state: ProductState = destinations.some((d) => d.disapprovedCountries?.length)
            ? "disapproved"
            : destinations.some((d) => d.approvedCountries?.length)
              ? "approved"
              : "pending";
          return {
            offerId: p.offerId,
            title: p.productAttributes?.title ?? p.offerId,
            state,
            issues: (p.productStatus?.itemLevelIssues ?? []).map((i) => issue(i.description, i.detail, i.documentation)),
          };
        }),
      issues: issues.map((i) => issue(i.title, i.detail, i.documentationUri)),
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read from Google", homepage: null, products: [], issues: [] };
  }
}
