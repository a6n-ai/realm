import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import type { ReactNode } from "react";
import { AppCurrencyProvider } from "@/components/app-currency";

/** The providers the shared dashboard components read, as the Next dashboard layout supplies them. The sidebar and header arrive with the dashboard phase. */
export function DashboardShell({ timezone, currency, children }: { timezone: string; currency: string; children: ReactNode }) {
  return (
    <TimezoneProvider tz={timezone}>
      <AppCurrencyProvider currency={currency}>
        <div className="admin-ui min-h-screen p-6">{children}</div>
      </AppCurrencyProvider>
    </TimezoneProvider>
  );
}
