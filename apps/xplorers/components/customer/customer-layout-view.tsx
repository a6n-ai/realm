import type { ReactNode } from "react";
import { Toaster } from "@foundry/ui/toast";
import { CustomerHeaderActions } from "@/components/customer/customer-header-actions";
import { CustomerShell } from "@/components/customer/customer-shell";
import { InviteBanner } from "@/components/customer/invite-banner";
import { PageTransition } from "@/components/motion/page-transition";
import type { customerShellData } from "@/lib/customer/shell.page-data";

type Shell = Awaited<ReturnType<typeof customerShellData>>;

/** The welcome questions get a bare page; everything else gets the header and navigation. */
export function CustomerLayoutView({ shell, welcome, children }: { shell: Shell; welcome: boolean; children: ReactNode }) {
  return (
    <>
      {welcome ? (
        <div className="mx-auto min-h-dvh w-full max-w-3xl px-4 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
      ) : (
        <CustomerShell
          actions={<CustomerHeaderActions coinBalance={shell.coinBalance} userPublicId={shell.userPublicId} notificationFeed={shell.notificationFeed} />}
        >
          {shell.invite !== undefined ? <InviteBanner inviter={shell.invite} /> : null}
          <PageTransition>{children}</PageTransition>
        </CustomerShell>
      )}
      <Toaster position="top-right" />
    </>
  );
}
