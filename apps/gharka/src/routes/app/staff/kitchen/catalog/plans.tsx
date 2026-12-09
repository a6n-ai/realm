import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { ListSkeleton } from "@foundry/console/list-skeleton";
import { ResourceTable } from "@foundry/console/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Panel } from "../../../../../components/page/panel";
import { errorText } from "../../../../../lib/error-copy";
import { plansFn } from "../../../../../lib/kitchen/kitchen.fns";

export const Route = createFileRoute("/app/staff/kitchen/catalog/plans")({
  loader: () => plansFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: PlansPage,
});

const n = (v: number | null) => (v === null ? "—" : v.toLocaleString("en-US"));

function PlansPage() {
  const plans = Route.useLoaderData();
  if (!plans) return <DeniedState />;
  return (
    <div className="grid gap-2 pb-8">
      <p className="px-4 text-sm text-muted-foreground">Daily targets and recommended prices for the Small / Medium / Large portions.</p>
      <Panel>
        <ResourceTable
          label="Plans"
          rows={plans}
          rowKey={(p) => p.key}
          empty="No plans yet. Import the workbook to add them."
          columns={[
            { header: "Plan", kind: "name", cell: (p) => (
              <span className="grid">
                <span>{p.name}</span>
                <span className="max-w-md truncate text-xs font-normal text-muted-foreground">{p.description}</span>
              </span>
            ) },
            { header: "kcal S / M / L", numeric: true, cell: (p) => `${n(p.kcal.S)} / ${n(p.kcal.M)} / ${n(p.kcal.L)}` },
            { header: "Protein S / M / L", numeric: true, secondary: true, cell: (p) => `${n(p.protein.S)} / ${n(p.protein.M)} / ${n(p.protein.L)} g` },
            { header: "AED a day S / M / L", numeric: true, cell: (p) => `${p.priceAed.S} / ${p.priceAed.M} / ${p.priceAed.L}` },
          ]}
        />
      </Panel>
    </div>
  );
}
