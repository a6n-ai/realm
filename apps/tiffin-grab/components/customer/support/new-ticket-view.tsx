import type { ReactNode } from "react";
import { PageHeader } from "@/components/kit";
import { NewTicketForm } from "@/components/customer/support/new-ticket-form";
import { BackLink } from "@/components/customer/support/parts";
import type { SupportOrderOptions } from "@/lib/support/support.page-data";
import { TICKET_CATEGORIES } from "@/lib/support/ticket-taxonomy";

export function NewTicketFormView({ options }: { options: SupportOrderOptions }) {
  return (
    <NewTicketForm
      categories={TICKET_CATEGORIES}
      orders={options.orders}
      defaultOrderId={options.defaultOrderId}
      // Sub-category is never defaulted — the customer picks it for their own case.
      defaultSubject={options.defaultSubject}
      {...(options.defaultOrderId ? { defaultCategory: "order" as const } : {})}
    />
  );
}

export function NewTicketView({ hours, children }: { hours: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <BackLink href="/me/support" label="Support" />
      <PageHeader eyebrow="Support" title="New" accent="ticket" subtitle="Tell us what's going on. You can attach photos or screenshots, and link a plan if it helps." />
      {hours}
      {children}
    </div>
  );
}
