import "@/app/styles/app.css";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { AppCurrencyProvider } from "@/components/app-currency";
import { MotionProvider } from "@/components/motion/motion-provider";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { getAppSettings } from "@/lib/settings";
import { resolveMode } from "@/lib/mode/resolve";
import { siteForPlanType } from "@/lib/brand";

// Subscribe and checkout animate with motion; the landing and marketing pages don't, so
// the provider lives here and in the app areas rather than in the root layout.
// data-mode / data-site drive the green tokens (globals.css); the proxy forwards the route in x-route.
export default async function PublicLayout({ children }: { children: ReactNode }) {
  const { currency, timezone } = await getAppSettings();
  const h = await headers();
  const mode = resolveMode(h.get("host"), await cookies(), null, h.get("x-route") ?? "/");
  return (
    <div data-mode={mode} data-site={siteForPlanType(mode)} className="contents">
      <AppCurrencyProvider currency={currency}>
        <TimezoneProvider tz={timezone}>
          <MotionProvider>
            {children}
          </MotionProvider>
        </TimezoneProvider>
      </AppCurrencyProvider>
    </div>
  );
}
