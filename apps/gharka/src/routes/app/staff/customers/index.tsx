import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { CellWhen, ResourceTable } from "@foundry/ui/admin/resource-table";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { PlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";
import { StatCards } from "../../../../components/page/stat";
import { CustomerDialog } from "../../../../components/customers/forms";
import { Panel } from "@foundry/ui/admin/panel";
import { PageHeader } from "../../../../components/shell/page-header";
import { customersFn } from "../../../../lib/customers/customers.fns";
import { EMIRATES, SORTS } from "../../../../lib/customers/schemas";
import { PAGE_SIZE } from "../../../../lib/customers/service";
import { errorText } from "../../../../lib/error-copy";
import { sourceName } from "../../../../lib/lead-sources/schemas";
import { ListToolbar, type Facet } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";

type Search = { q?: string; sort?: (typeof SORTS)[number]; app?: string; emirate?: string; page?: number };
type Emirate = (typeof EMIRATES)[number];
const FACETS: Facet[] = [
  { key: "app", label: "App login", options: [{ value: "yes", label: "Signed up" }, { value: "no", label: "Not signed up" }] },
  { key: "emirate", label: "Emirate", options: EMIRATES.map((e) => ({ value: e, label: e })) },
];
const SORT_LABEL = { newest: "Newest", oldest: "Oldest", name: "Name" } as const;
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" });

export const Route = createFileRoute("/app/staff/customers/")({
  validateSearch: (s: Record<string, unknown>): Search => ({ ...listSearch(s, "app", "emirate"), sort: SORTS.find((x) => x === s.sort) }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => customersFn({ data: { q: deps.q, sort: deps.sort ?? "newest", app: deps.app as "yes" | "no" | undefined, emirate: deps.emirate as Emirate | undefined, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Customers" crumbs={[{ label: "Customers" }]} />
      <CustomersHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CustomersPage,
});

// Also what shows while the list loads, so the figures, search, filter and sort never leave the page.
function CustomersHead({ stats, facets }: { stats?: { total: number; week: number; signedUp: number }; facets?: Facet[] }) {
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const sort = search.sort ?? "newest";
  return (
    <>
      <div className="px-4 pb-4">
        <StatCards
          items={[
            { label: "Total customers", value: stats?.total ?? "—", hint: "all time" },
            { label: "New this week", value: stats?.week ?? "—", hint: "added in the last 7 days" },
            { label: "Signed up", value: stats?.signedUp ?? "—", hint: "can log in to the app" },
          ]}
        />
      </div>
      <ListToolbar placeholder="Search name, email or phone" facets={facets}>
        <div className="flex gap-1" role="group" aria-label="Sort">
          {SORTS.map((s) => (
            <Button key={s} size="sm" variant={s === sort ? "secondary" : "ghost"} aria-pressed={s === sort} onClick={() => navigate({ search: { ...search, sort: s === "newest" ? undefined : s, page: undefined }, replace: true })}>
              {SORT_LABEL[s]}
            </Button>
          ))}
        </div>
      </ListToolbar>
    </>
  );
}

function CustomersPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const goTo = useNavigate();
  const [creating, setCreating] = useState(false);
  if (!data) return <DeniedState />;
  const add = data.canCreate ? (
    <Button onClick={() => setCreating(true)} prefix={<PlusIcon />}>
      New customer
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title="Customers" crumbs={[{ label: "Customers" }]} actions={add} />
      <CustomersHead stats={data.stats} facets={FACETS} />
      <Panel>
        <ResourceTable
          label="Customers"
          rows={data.rows}
          offset={(data.page - 1) * PAGE_SIZE}
          rowKey={(c) => c.id}
          rowLabel={(c) => c.name}
          rowHref={(c) => ({ to: `/app/staff/customers/${c.id}` })}
          empty={
            search.q || search.app || search.emirate ? (
              "No customer matches that search."
            ) : (
              <EmptyState icon={UsersIcon} title="No customers yet" description="Add the first one, or they appear here when they sign up and order." />
            )
          }
          columns={[
            { header: "Customer", kind: "name", cell: (c) => c.name },
            { header: "Phone", kind: "mono", cell: (c) => c.phone ?? "—" },
            { header: "Email", secondary: true, cell: (c) => c.email ?? "—" },
            { header: "Area", secondary: true, cell: (c) => c.area ?? "—" },
            { header: "Source", secondary: true, cell: (c) => sourceName(data.sources, c.source) },
            { header: "App", cell: (c) => (c.signedUp ? <Badge variant="secondary">Signed up</Badge> : null) },
            { header: "Added", kind: "time", cell: (c) => <CellWhen when={new Date(c.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai" })} text={dateFmt.format(c.createdAt)} /> },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {creating ? <CustomerDialog sources={data.sources} onClose={() => setCreating(false)} onCreated={(id) => void goTo({ to: "/app/staff/customers/$id", params: { id } })} /> : null}
    </>
  );
}
