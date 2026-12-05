import type { ReactNode } from "react";
import { BackLink } from "@/components/customer/support/parts";
import { SupportHoursNote } from "@/components/customer/support/support-hours";
import { TicketThread } from "@/components/customer/support/ticket-thread";
import type { SupportThreadData } from "@/lib/support/support.page-data";

export function TicketThreadView({ data: { hours, ...data } }: { data: SupportThreadData }) {
  return <TicketThread {...data} hours={hours ? <SupportHoursNote view={hours} compact /> : null} />;
}

export function TicketView({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    // Fills the screen between the app header and the tab bar (desktop: the page padding), so the
    // heading stays put and only the chat window scrolls. 177px = header 64 (+1 border) + main pt 16 + main pb 96.
    <div className="mx-auto flex h-[calc(100dvh-177px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-w-2xl flex-col gap-3 lg:h-[calc(100dvh-129px)]">
      <div className="shrink-0">
        <BackLink href="/me/support" label="Support" />
        {header}
      </div>
      {children}
    </div>
  );
}
