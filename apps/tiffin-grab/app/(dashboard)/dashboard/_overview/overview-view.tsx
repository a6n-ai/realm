import { Suspense, type ReactNode } from "react";
import { LayoutDashboardIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { ChartSkeleton } from "@/components/dashboard/analytics/skeletons";
import { StatCardsSkeleton } from "@/components/dashboard/stat-cards";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";
import type { overviewPageData } from "@/lib/overview/overview.page-data";
import { GlanceCardView } from "./glance-card";
import { KitchenWeekCardView } from "./kitchen-week-card";
import { LanesCardView } from "./lanes-card";
import { MenusCardView } from "./menus-card";
import { NeedsActionCardView } from "./needs-action-card";
import { RouteCardView } from "./route-card";
import { ServiceCardView } from "./service-card";
import { TodayQueue } from "./today-queue";

/** How an app waits for a section: Next awaits it on the server, TanStack streams it. */
export type WaitFor = <T>(value: Promise<T>, view: (value: T) => ReactNode) => ReactNode;

const QUEUE_SKELETON_COLUMNS = [
  { key: "type", label: "Type" },
  { key: "who", label: "Who" },
  { key: "what", label: "What" },
  { key: "since", label: "Waiting since" },
  { key: "action", label: "Action", align: "right" },
] as const;

export function OverviewView({ page, wait }: { page: Awaited<ReturnType<typeof overviewPageData>>; wait: WaitFor }) {
  const header = <PageHeader icon={LayoutDashboardIcon} title={page.title} subtitle={page.subtitle} />;
  if (page.state === "no-franchise") {
    return (
      <PageShell>
        {header}
        <Alert variant="destructive">
          <AlertTitle>No franchise access</AlertTitle>
          <AlertDescription>
            Your account isn&apos;t linked to any franchise, so there is nothing to show. Ask an admin to add you to a
            franchise.
          </AlertDescription>
        </Alert>
      </PageShell>
    );
  }
  if (page.state === "empty") {
    return (
      <PageShell>
        {header}
        <Alert>
          <AlertTitle>Nothing to show yet</AlertTitle>
          <AlertDescription>Your role has no overview access. Use the menu to open the pages you can use.</AlertDescription>
        </Alert>
      </PageShell>
    );
  }
  const { glance, action, service, menus, queue, route, lanes, kitchen } = page.sections;
  return (
    <PageShell>
      {header}

      {glance && (
        <Suspense fallback={<StatCardsSkeleton count={4} cols={4} />}>{wait(glance, (d) => <GlanceCardView data={d} />)}</Suspense>
      )}

      {/* Act first: what needs doing, how today is going, the menus to release. */}
      <CardGrid
        cards={[
          { key: "action", node: wait(action, (d) => <NeedsActionCardView data={d} />), h: 260 },
          service && { key: "service", node: wait(service, (d) => <ServiceCardView data={d} />), h: 260 },
          menus && { key: "menus", node: wait(menus, (d) => <MenusCardView data={d} />), h: 200 },
        ]}
      />

      {queue && (
        <div id="queue">
          <ChartCard title="Waiting on us" subtitle="Most urgent first. Verify a payment here; every other row opens its record." fill={false}>
            <Suspense fallback={<TableRowsSkeleton columns={QUEUE_SKELETON_COLUMNS} rows={6} serial={false} />}>
              {wait(queue, (q) => <TodayQueue {...q} />)}
            </Suspense>
          </ChartCard>
        </div>
      )}

      {/* Then dispatch: tomorrow's route and today's drivers. What to cook is in Kitchen week. */}
      <CardGrid
        cards={[
          route && { key: "route", node: wait(route, (d) => <RouteCardView data={d} />), h: 260 },
          lanes && { key: "lanes", node: wait(lanes, (d) => <LanesCardView lanes={d} />), h: 260 },
        ]}
      />

      {kitchen && (
        <Suspense fallback={<ChartSkeleton height={260} />}>{wait(kitchen, (d) => <KitchenWeekCardView data={d} />)}</Suspense>
      )}
    </PageShell>
  );
}

type GridCard = { key: string; node: ReactNode; h: number };

/**
 * Cards fill the row: auto-fit columns of at least 20rem, so two cards share the width a third
 * would have used (no empty cell when a card renders nothing, e.g. Tomorrow's route without OptimoRoute).
 */
function CardGrid({ cards }: { cards: (GridCard | undefined)[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-4">
      {cards.filter((c): c is GridCard => Boolean(c)).map((c) => (
        <Suspense key={c.key} fallback={<ChartSkeleton height={c.h} />}>
          {c.node}
        </Suspense>
      ))}
    </div>
  );
}
