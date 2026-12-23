import type { ComponentProps } from "react";
import { SectionCard } from "@/components/ds";
import { PaymentsPanel } from "./payments-panel";

/** Finance data only: the page data holds none of it for a viewer without finance:read. */
export function PaymentsSection({ data, currency, timezone }: { data: Omit<ComponentProps<typeof PaymentsPanel>, "currency" | "timezone">; currency: string; timezone: string }) {
  return (
    <SectionCard title="Payments" subtitle="Verify or reject claims, and share the pay link with the customer.">
      <PaymentsPanel {...data} currency={currency} timezone={timezone} />
    </SectionCard>
  );
}
