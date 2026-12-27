import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { tabClassName, tabListClassName } from "@foundry/ui/admin/search-tabs";
import { createFileRoute, Link, Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { FilterBar } from "../../../components/analytics/filter-bar";
import { PageHeader } from "../../../components/shell/page-header";
import { analyticsShellFn } from "../../../lib/analytics/filters.fns";
import { analyticsSearchSchema, type AnalyticsSearch } from "../../../lib/analytics/schemas";
import { TABS } from "../../../lib/analytics/tabs";
import { errorText } from "../../../lib/error-copy";

const CRUMBS = [{ label: "Analytics" }];

export const Route = createFileRoute("/app/staff/analytics")({
  validateSearch: (s: Record<string, unknown>): AnalyticsSearch => analyticsSearchSchema.parse(s),
  loaderDeps: ({ search }) => ({ from: search.from, to: search.to, range: search.range }),
  loader: ({ deps }) => analyticsShellFn({ data: deps }),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: AnalyticsLayout,
});

function AnalyticsLayout() {
  const shell = Route.useLoaderData();
  const search = Route.useSearch();
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (!shell) return <DeniedState />;
  // Ticket filters mean nothing on the other tabs, so only the shared ones carry over.
  const shared = { from: search.from, to: search.to, range: search.range, plan: search.plan, size: search.size, area: search.area };
  return (
    <>
      <PageHeader title="Analytics" crumbs={CRUMBS} />
      <div className="grid min-w-0 content-start gap-6 px-4 pb-8">
        <nav aria-label="Analytics sections" className={`${tabListClassName} mb-0`}>
          {TABS.filter((t) => shell.tabs.includes(t.key)).map((t) => {
            const to = `/app/staff/analytics/${t.key}`;
            const active = path.endsWith(`/analytics/${t.key}`);
            return (
              <Link key={t.key} to={to} search={shared} aria-current={active ? "page" : undefined} data-active={active} className={tabClassName}>
                {t.label}
              </Link>
            );
          })}
        </nav>
        <FilterBar {...shell} />
        <Outlet />
      </div>
    </>
  );
}
