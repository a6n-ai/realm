import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { runAction } from "@foundry/ui/admin/run-action";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ShoppingCartIcon } from "lucide-react";
import { ListToolbar } from "../../../components/page/list-toolbar";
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
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "plan", "who"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => unfinishedFn({ data: { ...deps, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title={TITLE} crumbs={[{ label: TITLE }]} />
      <ListToolbar placeholder="Search unfinished checkouts" />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: UnfinishedPage,
});

async function copyLink({ plan, portion, meals, period, set, count, start, end }: UnfinishedRow) {
  const link = createEstimateLinkFn({ data: { plan, portion, meals, period, set, count, start, end } }).then((r) => {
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
  const search = Route.useSearch();
  const router = useRouter();
  if (!data) return <DeniedState />;
  return (
    <>
      <PageHeader title={TITLE} crumbs={[{ label: TITLE }]} />
      <ListToolbar
        placeholder="Search unfinished checkouts"
        facets={[
          { key: "plan", label: "Plan", options: data.plans },
          { key: "who", label: "Who", options: [{ value: "customer", label: "Customer" }, { value: "visitor", label: "Visitor, not signed in" }] },
        ]}
      />
      <Panel>
        <ResourceTable
          label={TITLE}
          rows={data.rows}
          offset={(data.page - 1) * UNFINISHED_PAGE}
          rowKey={(d) => d.id}
          rowLabel={(d) => d.customerName}
          // A visitor who never signed in has no customer page.
          rowHref={(d) =>
            d.customerId ? { to: `/app/staff/customers/${d.customerId}` } : { to: "/app/staff/unfinished", search }}
          menu={(d) => [
            { label: "Copy estimate link", hidden: !data.canEstimate, onSelect: () => void copyLink(d) },
            { label: "Open WhatsApp", hidden: !d.phone, onSelect: () => void window.open(whatsAppUrl(d.phone!), "_blank", "noopener,noreferrer") },
            { label: "Email", hidden: !d.email, onSelect: () => void window.open(`mailto:${d.email}`) },
            { label: "Dismiss", hidden: !data.canDismiss, onSelect: () => void runAction(() => dismissDraftFn({ data: { id: d.id } }), "Dismissed", () => router.invalidate(), errorText) },
          ]}
          empty={
            search.q || search.plan || search.who ? (
              "No unfinished checkout matches that search."
            ) : (
              <EmptyState icon={ShoppingCartIcon} title="No unfinished checkouts" description="Visitors who ask for a sign-in code on the plan page and do not order show up here after 30 minutes." />
            )
          }
          columns={[
            { header: "Customer", kind: "name", cell: (d) => d.customerName },
            { header: "Contact", secondary: true, cell: (d) => d.phone ?? (d.customerId ? "None" : `${d.email ?? "Hidden"}, not signed in`) },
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
