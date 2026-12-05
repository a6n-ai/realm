import "@/app/styles/app.css";
import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { FunnelLayoutView } from "@/components/checkout/funnel-layout-view";
import { funnelShellData } from "@/lib/account/funnel-shell.page-data";

export default async function PublicLayout({ children }: { children: ReactNode }) {
  const h = await headers();
  // The proxy forwards the route in x-route.
  const shell = await funnelShellData({ host: h.get("host"), cookies: await cookies(), route: h.get("x-route") ?? "/" });
  return <FunnelLayoutView {...shell}>{children}</FunnelLayoutView>;
}
