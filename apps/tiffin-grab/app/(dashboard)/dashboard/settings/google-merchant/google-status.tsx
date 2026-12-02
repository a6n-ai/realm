import { Badge } from "@foundry/ui/badge";
import { Skeleton } from "@foundry/ui/skeleton";
import { AdminNotice } from "@/components/ds/admin-notice";
import { merchantDeps } from "@/lib/google/merchant/config";
import { merchantStatus, type MerchantStatus, type ProductState, type StatusIssue } from "@/lib/google/merchant/status";
import { ClaimWebsiteButton } from "./merchant-forms";

const STATE: Record<ProductState, { label: string; variant: "success" | "warning" | "danger" }> = {
  approved: { label: "Approved", variant: "success" },
  pending: { label: "In review", variant: "warning" },
  disapproved: { label: "Not approved", variant: "danger" },
};

function Issues({ issues }: { issues: StatusIssue[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {issues.map((i, n) => (
        <li key={`${i.title}-${n}`} className="flex flex-col gap-1 text-sm">
          <span>{i.title}</span>
          <span className="text-muted-foreground">
            {i.detail}{" "}
            {i.url ? (
              <a href={i.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                How to fix
              </a>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One line of totals, then each distinct issue once with the listings it affects: Google repeats the same issue on every product. */
function ListingStatus({ products }: { products: MerchantStatus["products"] }) {
  const count = (state: ProductState) => products.filter((p) => p.state === state).length;
  const blocked = products.filter((p) => p.blockedByAccount).length;
  const groups = new Map<string, { issue: StatusIssue; names: string[] }>();
  for (const p of products) {
    for (const i of p.issues) {
      const key = `${i.title}\n${i.detail}`;
      const group = groups.get(key) ?? { issue: i, names: [] };
      group.names.push(p.title);
      groups.set(key, group);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <span className="text-sm font-medium">Listings</span>
      {products.length === 0 ? (
        <p className="text-muted-foreground text-sm">Google has no products from here yet. New ones can take a few minutes to appear.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{products.length} listed</span>
            <Badge variant="success">{count("approved")} approved</Badge>
            <Badge variant="warning">{count("pending")} in review</Badge>
            <Badge variant="danger">{count("disapproved")} not approved</Badge>
          </div>
          {blocked > 0 ? <p className="text-muted-foreground text-sm">{blocked === products.length ? "Every listing is" : `${blocked} listings are`} also held back by the account issue above.</p> : null}
          {groups.size === 0 ? <p className="text-muted-foreground text-sm">Google reports no issues on the listings themselves.</p> : null}
          <ul className="divide-border flex flex-col divide-y">
            {[...groups.values()].map((g) => (
              <li key={`${g.issue.title}-${g.issue.detail}`} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <Issues issues={[g.issue]} />
                <details className="text-sm">
                  <summary className="text-muted-foreground hover:text-foreground cursor-pointer">
                    {g.names.length} {g.names.length === 1 ? "listing" : "listings"} affected
                  </summary>
                  <ul className="text-muted-foreground mt-2 flex list-disc flex-col gap-1 pl-5 text-xs">
                    {g.names.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
export async function GoogleStatus() {
  const status = await merchantStatus(merchantDeps);
  if (!status) return <p className="text-muted-foreground text-sm">Connect an account to see what Google says about it.</p>;
  if (status.error) {
    return (
      <AdminNotice tone="danger" title="Could not read from Google">
        {status.error}
      </AdminNotice>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">Website</span>
          <span className="text-muted-foreground break-all text-sm">{status.homepage?.uri ?? "No website set in Merchant Center"}</span>
        </div>
        {status.homepage?.claimed ? <Badge variant="success">Claimed</Badge> : <ClaimWebsiteButton />}
      </div>

      <div className="flex flex-col gap-3">
        <span className="text-sm font-medium">Account issues</span>
        {status.issues.length ? <Issues issues={status.issues} /> : <p className="text-muted-foreground text-sm">Google reports none.</p>}
      </div>

      <ListingStatus products={status.products} />
    </div>
  );
}

export function GoogleStatusSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}
