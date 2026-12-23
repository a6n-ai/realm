import { LifeBuoyIcon } from "lucide-react";
import { PageHeader, PageShell } from "@foundry/design-system";
import { NewTicketControl } from "@/components/customer/support/new-ticket-control";
import { TicketsList } from "@/components/customer/support/tickets-list";
import type { supportPageData } from "@/lib/customer/support.page-data";
import { TICKET_CATEGORIES } from "@/lib/support/ticket-taxonomy";

export function SupportView({ bookingOptions, preselected, tickets, timezone }: Awaited<ReturnType<typeof supportPageData>>) {
  return (
    <PageShell>
      <PageHeader icon={LifeBuoyIcon} title="Support" subtitle="Start a chat on a topic, or pick up where you left off." />
      <div className="mx-auto flex max-w-2xl flex-col gap-10">
        <NewTicketControl
          categories={TICKET_CATEGORIES}
          bookings={bookingOptions}
          defaultBookingId={preselected}
          {...(preselected ? { defaultCategory: "booking" as const } : {})}
        />
        <TicketsList tickets={tickets} timezone={timezone} />
      </div>
    </PageShell>
  );
}
