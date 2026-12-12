import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { CellWhen, ResourceTable } from "@foundry/ui/admin/resource-table";
import { useConsoleRouter } from "@foundry/ui/admin/router";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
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
import { SORTS } from "../../../../lib/customers/schemas";
import { errorText } from "../../../../lib/error-copy";
import { sourceName } from "../../../../lib/lead-sources/schemas";

type Search = { q?: string; sort?: (typeof SORTS)[number]; page?: number };
const SORT_LABEL = { newest: "Newest", oldest: "Oldest", name: "Name" } as const;
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" });

export const Route = createFileRoute("/app/staff/customers/")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    q: typeof s.q === "string" && s.q ? s.q.slice(0, 100) : undefined,
    sort: SORTS.find((x) => x === s.sort),
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => customersFn({ data: { q: deps.q, sort: deps.sort ?? "newest", page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Customers" crumbs={[{ label: "Customers" }]} />
      <CustomersHead />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CustomersPage,
});

// Also what shows while the list loads, so the figures, search and sort never leave the page.
function CustomersHead({ stats }: { stats?: { total: number; week: number; signedUp: number } }) {
  const search = Route.useSearch();
  const navigate = useConsoleRouter().useNavigate();
  const [q, setQ] = useUrlFilter("q");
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
      <Toolbar
        search={<SearchInput value={q} onChange={setQ} placeholder="Search name, email or phone" />}
        filters={
          <div className="flex gap-1" role="group" aria-label="Sort">
            {SORTS.map((s) => (
              <Button key={s} size="sm" variant={s === sort ? "secondary" : "ghost"} aria-pressed={s === sort} onClick={() => navigate({ search: { ...search, sort: s === "newest" ? undefined : s, page: undefined }, replace: true })}>
                {SORT_LABEL[s]}
              </Button>
            ))}
          </div>
        }
      />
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
      <CustomersHead stats={data.stats} />
      <Panel>
        <ResourceTable
          label="Customers"
          rows={data.rows}
          offset={(data.page - 1) * 25}
          rowKey={(c) => c.id}
          rowLabel={(c) => c.name}
          rowHref={(c) => ({ to: `/app/staff/customers/${c.id}` })}
          empty={
            search.q ? (
              "No customer matches that search."
            ) : (
              <EmptyState icon={UsersIcon} title="No customers yet" description="Add the first one, or they appear here when they sign up and order." action={add} />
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
        <Pager page={data.page} hasNext={data.hasNext} />
      </div>
      {creating ? <CustomerDialog sources={data.sources} onClose={() => setCreating(false)} onCreated={(id) => void goTo({ to: "/app/staff/customers/$id", params: { id } })} /> : null}
    </>
  );
}
