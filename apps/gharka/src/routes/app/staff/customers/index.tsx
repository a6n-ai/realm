import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { EmptyState } from "@foundry/console/empty-state";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { Pager } from "@foundry/console/pager";
import { CellWhen, ResourceTable } from "@foundry/console/resource-table";
import { useConsoleRouter } from "@foundry/console/router";
import { SearchInput, Toolbar } from "@foundry/console/toolbar";
import { useUrlFilter } from "@foundry/console/use-url-filter";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { PlusIcon, UsersIcon } from "lucide-react";
import { useState } from "react";
import { CustomerDialog, sourceLabel } from "../../../../components/customers/forms";
import { Panel } from "../../../../components/page/panel";
import { PageHeader } from "../../../../components/shell/page-header";
import { customersFn } from "../../../../lib/customers/customers.fns";
import { SORTS } from "../../../../lib/customers/schemas";
import { errorText } from "../../../../lib/error-copy";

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
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CustomersPage,
});

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="grid gap-1 rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-mono text-2xl tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function CustomersPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useConsoleRouter();
  const navigate = router.useNavigate();
  const [q, setQ] = useUrlFilter("q");
  const goTo = useNavigate();
  const [creating, setCreating] = useState(false);
  if (!data) return <DeniedState />;
  const sort = search.sort ?? "newest";
  const add = data.canCreate ? (
    <Button onClick={() => setCreating(true)}>
      <PlusIcon /> New customer
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title="Customers" crumbs={[{ label: "Customers" }]} actions={add} />
      <div className="grid gap-3 px-4 pb-4 sm:grid-cols-3">
        <Stat label="Total customers" value={data.stats.total} hint="all time" />
        <Stat label="New this week" value={data.stats.week} hint="added in the last 7 days" />
        <Stat label="Signed up" value={data.stats.signedUp} hint="can log in to the app" />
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
            { header: "Source", secondary: true, cell: (c) => sourceLabel(c.source) },
            { header: "App", cell: (c) => (c.signedUp ? <Badge variant="secondary">Signed up</Badge> : null) },
            { header: "Added", kind: "time", cell: (c) => <CellWhen when={new Date(c.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai" })} text={dateFmt.format(c.createdAt)} /> },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} hasNext={data.hasNext} />
      </div>
      {creating ? <CustomerDialog onClose={() => setCreating(false)} onCreated={(id) => void goTo({ to: "/app/staff/customers/$id", params: { id } })} /> : null}
    </>
  );
}
