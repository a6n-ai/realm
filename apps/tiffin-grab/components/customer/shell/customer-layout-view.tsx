import type { ReactNode } from "react";
import { siteForPlanType } from "@/lib/brand";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { AppCurrencyProvider } from "@/components/app-currency";
import { ConsentNudge } from "@/components/customer/consent-nudge";
import { OrbNavOverlay } from "@/components/customer/orb-loading";
import { CustomerShell } from "@/components/customer/shell/customer-shell";
import { MotionProvider } from "@/components/motion/motion-provider";
import type { CustomerShellData } from "@/lib/account/customer-shell.page-data";

/** Everything around a /me page. `review` is the top-bar review request. */
export function CustomerLayoutView({ data, review, children }: { data: CustomerShellData; review: ReactNode; children: ReactNode }) {
  const { timezone, currency, mode, ...shell } = data;
  return (
    <div className="crm-app customer-app" data-mode={mode} data-site={siteForPlanType(mode)}>
      <AppCurrencyProvider currency={currency}>
        <TimezoneProvider tz={timezone}>
          <MotionProvider>
            {review}
            <ConsentNudge />
            <OrbNavOverlay />
            <CustomerShell {...shell} mode={mode}>
              {children}
            </CustomerShell>
          </MotionProvider>
        </TimezoneProvider>
      </AppCurrencyProvider>
    </div>
  );
}
