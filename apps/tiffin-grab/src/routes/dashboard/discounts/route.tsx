import { createFileRoute, Outlet } from "@tanstack/react-router";
import { TicketPercentIcon } from "lucide-react";
import { DiscountsTabs } from "@/app/(dashboard)/dashboard/discounts/discounts-tabs";
import { PageHeader, PageShell } from "@/components/ds";
import { SectionDateRange } from "@/components/filters/section-date-range";

// Frame only: each page's loader checks discount:read, as the Next layout did.
export const Route = createFileRoute("/dashboard/discounts")({
  component: function Discounts() {
    return (
      <PageShell>
        <PageHeader icon={TicketPercentIcon} title="Discounts" />
        <DiscountsTabs />
        <SectionDateRange />
        <div className="min-w-0">
          <Outlet />
        </div>
      </PageShell>
    );
  },
});
