import type { ReactNode } from "react";
import { PageHeader } from "@/components/kit";
import { HowSupportWorks } from "@/components/customer/support/how-support-works";
import { NewTicketControl } from "@/components/customer/support/new-ticket-control";
import { TopicCards } from "@/components/customer/support/topic-cards";
import type { SupportOrderOptions } from "@/lib/support/support.page-data";
import { TICKET_CATEGORIES } from "@/lib/support/ticket-taxonomy";

/** The support page's heading; without options yet, it stands alone. */
export function SupportHeaderView({ options }: { options?: SupportOrderOptions }) {
  return (
    <PageHeader
      eyebrow="Support"
      title="How can we"
      accent="help?"
      subtitle="Pick a topic or start a new ticket. We reply right here."
      action={
        options ? (
          <NewTicketControl
            categories={TICKET_CATEGORIES}
            orders={options.orders}
            defaultOrderId={options.defaultOrderId}
            {...(options.defaultOrderId ? { defaultCategory: "order" as const } : {})}
          />
        ) : undefined
      }
    />
  );
}

export function SupportHomeView({ header, hours, tickets }: { header: ReactNode; hours: ReactNode; tickets: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {header}
      {hours}
      <TopicCards />
      {tickets}
      <HowSupportWorks />
    </div>
  );
}
