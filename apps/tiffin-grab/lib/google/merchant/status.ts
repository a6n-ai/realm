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
  /** `blockedByAccount`: Google also reports one of the account's issues on this product, which is not repeated in `issues`. */
  products: { offerId: string; title: string; state: ProductState; issues: StatusIssue[]; blockedByAccount: boolean }[];
  issues: StatusIssue[];
};

// The link is rendered in the admin: only an https one.
const issue = (title: string | undefined, detail: string | undefined, url: string | undefined): StatusIssue => ({
  title: title ?? "Issue",
  detail: detail ?? "",
  url: url?.startsWith("https://") ? url : null,
});

// Google repeats an issue for each destination and country it applies to: one line each is enough.
const unique = (issues: StatusIssue[]) => [...new Map(issues.map((i) => [`${i.title}\n${i.detail}`, i])).values()];
/** Google's own view of the account and of the products in our data source. Null while not connected; never throws. */
export async function merchantStatus(deps: SyncDeps): Promise<MerchantStatus | null> {
  try {
    const cfg = await deps.merchant.get();
    if (!cfg.installed || !cfg.accountId || !cfg.dataSource) return null;
    const api = await merchantClient(deps);
    const [homepage, products, issues] = await Promise.all([api.homepage(cfg.accountId), api.listProducts(cfg.accountId), api.listIssues(cfg.accountId)]);
    const accountIssues = unique(issues.map((i) => issue(i.title, i.detail, i.documentationUri)));
    const accountTitles = new Set(accountIssues.map((i) => i.title.toLowerCase()));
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
          const own = unique((p.productStatus?.itemLevelIssues ?? []).map((i) => issue(i.description, i.detail, i.documentation)));
          return {
            offerId: p.offerId,
            title: p.productAttributes?.title ?? p.offerId,
            state,
            issues: own.filter((i) => !accountTitles.has(i.title.toLowerCase())),
            blockedByAccount: own.some((i) => accountTitles.has(i.title.toLowerCase())),
          };
        }),
      issues: accountIssues,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read from Google", homepage: null, products: [], issues: [] };
  }
}
