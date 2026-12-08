import type { ReactNode } from "react";
import { siteForPlanType } from "@/lib/brand";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { AppCurrencyProvider } from "@/components/app-currency";
import { MotionProvider } from "@/components/motion/motion-provider";
import type { funnelShellData } from "@/lib/account/funnel-shell.page-data";

// The motion provider lives here, not in the root layout: public pages don't animate with it.
export function FunnelLayoutView({ currency, timezone, mode, children }: Awaited<ReturnType<typeof funnelShellData>> & { children: ReactNode }) {
  return (
    <div data-mode={mode} data-site={siteForPlanType(mode)} className="contents">
      <AppCurrencyProvider currency={currency}>
        <TimezoneProvider tz={timezone}>
          <MotionProvider>{children}</MotionProvider>
        </TimezoneProvider>
      </AppCurrencyProvider>
    </div>
  );
}
