import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { runAction } from "@foundry/ui/admin/run-action";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ShoppingCartIcon } from "lucide-react";
import { listSearch } from "../../../components/page/paging";
import { dateTime } from "../../../components/payments/format";
import { PageHeader } from "../../../components/shell/page-header";
import { whatsAppUrl } from "../../../lib/customers/phone";
import { errorText } from "../../../lib/error-copy";
import { createEstimateLinkFn } from "../../../lib/estimate/estimate.fns";
import { formatAed } from "../../../lib/plan-builder";
import { UNFINISHED_PAGE, type UnfinishedRow } from "../../../lib/unfinished/service";
import { dismissDraftFn, unfinishedFn } from "../../../lib/unfinished/unfinished.fns";

const TITLE = "Unfinished checkouts";

export const Route = createFileRoute("/app/staff/unfinished")({
  validateSearch: (s: Record<string, unknown>): { page?: number } => ({ page: listSearch(s).page }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => unfinishedFn({ data: { page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title={TITLE} crumbs={[{ label: TITLE }]} />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: UnfinishedPage,
});

async function copyLink({ plan, portion, meals, period, set, count }: UnfinishedRow) {
  const link = createEstimateLinkFn({ data: { plan, portion, meals, period, set, count } }).then((r) => {
    if (typeof r !== "string") throw new Error(r.code);
    return r;
  });
  try {
    // Safari only copies from the tap itself, so the clipboard gets the promise, not the finished text.
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": link.then((t) => new Blob([t], { type: "text/plain" })) })]);
    toast.success("Estimate link copied");
  } catch {
    await link.then(
      (url) => toast.error(`Could not copy. The link is ${url}`),
      (e) => toast.error(errorText(e)),
    );
  }
}

function UnfinishedPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title={TITLE} crumbs={[{ label: TITLE }]} />
      <Panel>
        <ResourceTable
          label={TITLE}
          rows={data.rows}
          offset={(data.page - 1) * UNFINISHED_PAGE}
          rowKey={(d) => d.id}
          rowLabel={(d) => d.customerName}
          rowHref={(d) => ({ to: `/app/staff/customers/${d.customerId}` })}
          menu={(d) => [
            { label: "Copy estimate link", hidden: !data.canEstimate, onSelect: () => void copyLink(d) },
            { label: "Open WhatsApp", hidden: !d.phone, onSelect: () => void window.open(whatsAppUrl(d.phone!), "_blank", "noopener,noreferrer") },
            { label: "Dismiss", hidden: !data.canDismiss, onSelect: () => void runAction(() => dismissDraftFn({ data: { id: d.id } }), "Dismissed", () => router.invalidate(), errorText) },
          ]}
          empty={<EmptyState icon={ShoppingCartIcon} title="No unfinished checkouts" description="Customers who sign in on the plan page and do not order show up here after 30 minutes." />}
          columns={[
            { header: "Customer", kind: "name", cell: (d) => d.customerName },
            { header: "Phone", secondary: true, cell: (d) => d.phone ?? "None" },
            { header: "Picked", secondary: true, cell: (d) => d.picked },
            { header: "Price today", numeric: true, cell: (d) => (d.totalAed === null ? "Not on sale" : formatAed(d.totalAed)) },
            { header: "When", secondary: true, cell: (d) => dateTime.format(d.updatedAt) },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
    </>
  );
}
