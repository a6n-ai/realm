import "@/app/styles/app.css";
import { Suspense, type ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { CustomerLayoutView } from "@/components/customer/shell/customer-layout-view";
import { customerGate } from "@/lib/account/customer-gate";
import { customerShellData } from "@/lib/account/customer-shell.page-data";
import { ReviewNudge } from "./me/review-nudge";

// Every page under here is auth-gated (getSession() reads headers()), so none can
// ever actually be static — this stops Next from wastefully rendering all of them
// once at build time only to discard the result.
export const dynamic = "force-dynamic";

export default async function CustomerLayout({ children }: { children: ReactNode }) {
  const { user } = await customerGate();
  const data = await customerShellData(user, { host: (await headers()).get("host"), cookies: await cookies() });
  return (
    // The review request streams in on every customer page and never blocks the shell.
    <CustomerLayoutView data={data} review={<Suspense fallback={null}><ReviewNudge /></Suspense>}>
      {children}
    </CustomerLayoutView>
  );
}
