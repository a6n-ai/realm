import { Badge } from "@foundry/ui/badge";
import { Skeleton } from "@foundry/ui/skeleton";
import { AdminNotice } from "@/components/ds/admin-notice";
import { merchantDeps } from "@/lib/google/merchant/config";
import { merchantStatus, type ProductState, type StatusIssue } from "@/lib/google/merchant/status";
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

      <div className="flex flex-col gap-3">
        <span className="text-sm font-medium">Products</span>
        {status.products.length === 0 ? (
          <p className="text-muted-foreground text-sm">Google has no products from here yet. New ones can take a few minutes to appear.</p>
        ) : (
          <ul className="divide-border flex flex-col divide-y">
            {status.products.map((p) => (
              <li key={p.offerId} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm">{p.title}</span>
                  <Badge variant={STATE[p.state].variant}>{STATE[p.state].label}</Badge>
                </div>
                {p.issues.length ? <Issues issues={p.issues} /> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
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
