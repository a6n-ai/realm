import { createFileRoute } from "@tanstack/react-router";
import { MegaphoneIcon } from "lucide-react";
import Loading from "@/app/(dashboard)/dashboard/settings/promotions/[id]/loading";
import { PromotionForm } from "@/app/(dashboard)/dashboard/settings/promotions/promotion-form";
import { PageHeader } from "@/components/ds";
import { loadPromotion } from "../../../../lib/settings-misc.fns";

export const Route = createFileRoute("/dashboard/settings/promotions/$id")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ site: search.site }),
  loader: ({ params, deps }) => loadPromotion({ data: { id: params.id, site: deps.site } }),
  pendingComponent: Loading,
  component: function Promotion() {
    const { title, site, timezone, coupons, initial } = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <PageHeader icon={MegaphoneIcon} title={title} subtitle={`${site === "healthgrab" ? "HealthGrab" : "TiffinGrab"} promotion. Choose where it shows, when it runs, and what it says.`} />
        <PromotionForm site={site} timezone={timezone} coupons={coupons} initial={initial} />
      </div>
    );
  },
});
