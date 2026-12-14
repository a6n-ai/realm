import { cn } from "@foundry/ui/cn";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell, SignOutButton } from "../../components/subscribe/customer-shell";
import { DeliveryForm } from "../../components/subscribe/delivery-form";
import { getShell } from "../../lib/auth/shell.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn } from "../../lib/subscribe/me.fns";

export const Route = createFileRoute("/app/account")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (shell?.organization) throw redirect({ to: "/app/staff" });
  },
  loader: async () => {
    const [me, urls] = await Promise.all([meFn(), getSiteUrls()]);
    // Signed out, or an account we could not link: the plan page explains either.
    if (me.state !== "ok") throw redirect({ to: "/app/home" });
    return { me, ...urls };
  },
  head: () => ({ meta: [{ title: "Account - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: AccountPage,
});

function AccountPage() {
  const { me, publicUrl } = Route.useLoaderData();
  const router = useRouter();
  const [saved, setSaved] = useState(false);

  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="account">
      <main data-page="app-account" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="type-h2 font-bold">Account</h1>
            <p className="type-body-s text-muted-foreground">Signed in as {me.email}</p>
          </div>
          <div className={cn(CARD, "flex flex-col gap-4 p-5 sm:p-8")}>
            <DeliveryForm
              profile={me.profile}
              submitLabel="Save"
              onSaved={async () => {
                setSaved(true);
                await router.invalidate();
              }}
            />
            {saved ? (
              <p role="status" className="type-body-s text-muted-foreground">
                Saved.
              </p>
            ) : null}
          </div>
          <SignOutButton />
        </div>
      </main>
    </CustomerShell>
  );
}
