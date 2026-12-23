import { createFileRoute } from "@tanstack/react-router";
import { CalculatorIcon } from "lucide-react";
import Link from "@/lib/web/link";
import { AssumptionsForm } from "@/app/(dashboard)/dashboard/analytics/profitability/assumptions-form";
import Loading from "@/app/(dashboard)/dashboard/settings/costing/loading";
import { PageHeader } from "@/components/ds";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@foundry/ui/card";
import { loadCosting } from "../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/costing")({
  loader: () => loadCosting(),
  pendingComponent: Loading,
  component: Costing,
});

function Costing() {
  const current = Route.useLoaderData();
  return (
    <div className="grid gap-6">
      <PageHeader icon={CalculatorIcon} title="Costing" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <Card>
          <CardHeader>
            <CardTitle>Costs and margins</CardTitle>
            <CardDescription>Used by Analytics → Profitability and by staff pricing in Estimate and New order.</CardDescription>
          </CardHeader>
          <CardContent>
            <AssumptionsForm current={current} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>How cost is worked out</CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground flex flex-col gap-3 text-sm">
            <p>
              Food per tiffin comes from each meal size&apos;s items at the{" "}
              <Link href="/dashboard/catalog/cost-rates" className="text-primary underline-offset-4 hover:underline">
                category cost rates
              </Link>
              . A meal size with a Cost price uses that instead.
            </p>
            <p>Plan cost = (food + driver + other per tiffin) × tiffins. Marketing and salaries stay in Profitability only.</p>
            <p>Staff see the cost, margin and a recommended max discount on every quote. These are recommendations only: discounts past them get a warning but still apply. Customers never see cost or margin.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
