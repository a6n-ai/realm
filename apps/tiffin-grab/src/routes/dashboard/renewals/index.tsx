import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/renewals/(index)/loading";
import { RenewalFactsLegend } from "@/app/(dashboard)/dashboard/renewals/fact-tags";
import { RenewalCards } from "@/app/(dashboard)/dashboard/renewals/renewal-cards";
import { RenewalsChrome } from "@/app/(dashboard)/dashboard/renewals/renewals-chrome";
import { RenewalsExportButton } from "@/app/(dashboard)/dashboard/renewals/renewals-export-button";
import { RenewalsList, RenewedCustomersList } from "@/app/(dashboard)/dashboard/renewals/renewals-list";
import { renewalFacets } from "@/lib/renewals/renewals-facets";
import { loadRenewals } from "../../../lib/renewals.fns";

export const Route = createFileRoute("/dashboard/renewals/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadRenewals({ data: deps.query }),
  pendingComponent: Loading,
  component: function RenewalsPage() {
    const { frame, counts, plans, customers } = Route.useLoaderData();
    const { f, timezone, ownerOptions, canWallet, canFinance, page, size } = frame;
    const spec = renewalFacets(f, ownerOptions, canFinance);
    return (
      <RenewalsChrome
        f={f}
        timezone={timezone}
        actions={<RenewalsExportButton />}
        stats={<RenewalCards f={f} timezone={timezone} c={counts} />}
        listAction={f.tab === "customers" ? undefined : <RenewalFactsLegend />}
        list={
          customers ? (
            <RenewedCustomersList {...customers} page={page} size={size} spec={spec} canFinance={canFinance} />
          ) : (
            plans && <RenewalsList {...plans} page={page} size={size} trial={f.type === "trial"} spec={spec} canWallet={canWallet} canFinance={canFinance} />
          )
        }
      />
    );
  },
});
