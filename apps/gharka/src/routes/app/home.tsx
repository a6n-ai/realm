import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { MyPlans } from "../../components/subscribe/my-plans";
import { PageHeader } from "../../components/subscribe/page-header";
import { SignIn } from "../../components/subscribe/sign-in";
import { authClient } from "../../lib/auth/client";
import { getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn } from "../../lib/subscribe/me.fns";

export const Route = createFileRoute("/app/home")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (shell?.organization) throw redirect({ to: "/app/staff" });
  },
  loader: async () => {
    const [me, urls, config] = await Promise.all([meFn(), getSiteUrls(), getSignUpConfigFn()]);
    if (me.state === "staff") throw redirect({ to: "/app/staff" });
    return { me, ...urls, siteKey: config.siteKey };
  },
  head: () => ({ meta: [{ title: "My plan - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: HomePage,
});

function HomePage() {
  const { me, publicUrl, appUrl, siteKey } = Route.useLoaderData();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signOut() {
    setError(null);
    setPending(true);
    try {
      const res = await authClient.signOut().catch(() => ({ error: true }));
      if (res.error) {
        setError("Could not sign out. Try again.");
        return;
      }
      await router.invalidate();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <PageHeader publicUrl={publicUrl} appUrl={appUrl} />
      <main data-page="app-home" className={`${PAGE} pt-2 pb-16`}>
        {me.state === "signed_out" ? (
          <section className={`${CARD} mx-auto flex w-full max-w-lg flex-col gap-6 p-5 transition-opacity duration-200 sm:p-10 motion-reduce:transition-none starting:opacity-0`}>
            <h1 className="type-h2 font-bold">Sign in to see your plan</h1>
            <SignIn siteKey={siteKey} onDone={() => router.invalidate()} />
          </section>
        ) : me.state === "conflict" ? (
          <section className={`${CARD} mx-auto flex w-full max-w-lg flex-col gap-5 p-5 transition-opacity duration-200 sm:p-10 motion-reduce:transition-none starting:opacity-0`}>
            <h1 className="type-h2 font-bold">My plan</h1>
            <p role="alert" className="type-body">
              We could not set up this account. Please contact us.
            </p>
            {error ? (
              <p role="alert" className="type-caption text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="button" variant="outline" className="min-h-11 self-start rounded-full px-6" disabled={pending} onClick={signOut}>
              {pending ? "Signing out" : "Sign out"}
            </Button>
          </section>
        ) : (
          <div className="flex flex-col gap-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <h1 className="type-h2 font-bold">My plan</h1>
                <p className="type-body-s text-muted-foreground">{me.profile.name || me.email}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link to="/app/support" search={{ order: undefined }} className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 rounded-full px-6")}>
                  Support
                </Link>
                {me.coins !== 0 || me.referrals ? (
                  <Link to="/app/coins" className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 rounded-full px-6")}>
                    Coins
                  </Link>
                ) : null}
                <Link to="/app/account" className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 rounded-full px-6")}>
                  Account
                </Link>
                <Button type="button" variant="outline" className="min-h-11 rounded-full px-6" disabled={pending} onClick={signOut}>
                  {pending ? "Signing out" : "Sign out"}
                </Button>
                {error ? (
                  <p role="alert" className="type-caption text-destructive">
                    {error}
                  </p>
                ) : null}
              </div>
            </div>
            <MyPlans plans={me.plans} planUrl={publicUrl} />
          </div>
        )}
      </main>
    </>
  );
}
