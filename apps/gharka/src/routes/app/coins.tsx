import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { PAGE } from "../../components/home/parts";
import { BOX } from "../../components/subscribe/coins-panel";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { ReferView } from "../../components/subscribe/refer-view";
import { SignIn } from "../../components/subscribe/sign-in";
import { getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { myCoinsFn } from "../../lib/coins/coins.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn } from "../../lib/subscribe/me.fns";
import { CoinsPending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/coins")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (shell?.organization) throw redirect({ to: "/app/staff" });
  },
  loader: async () => {
    // meFn links the account first, and tells signed out from an account that cannot be set up.
    const [me, urls, config] = await Promise.all([meFn(), getSiteUrls(), getSignUpConfigFn()]);
    if (me.state === "staff") throw redirect({ to: "/app/staff" });
    const coins = me.state === "ok" ? await myCoinsFn() : null;
    return { me, coins, ...urls, siteKey: config.siteKey };
  },
  // Opens from the cache; a save or a refresh reloads it.
  staleTime: 60_000,
  head: () => ({ meta: [{ title: "Refer a friend - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: CoinsPending,
  component: CoinsPage,
});

function CoinsPage() {
  const { me, coins, publicUrl, siteKey } = Route.useLoaderData();
  const router = useRouter();
  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="refer">
      <main data-page="app-coins" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          {me.state === "signed_out" ? (
            <section className={BOX}>
              <h1 className="type-h2 font-bold">Sign in to see your coins</h1>
              <SignIn siteKey={siteKey} askName={false} onDone={() => router.invalidate()} />
            </section>
          ) : coins ? (
            <ReferView coins={coins} publicUrl={publicUrl} />
          ) : (
            <section className={BOX}>
              <h1 className="type-h2 font-bold">My coins</h1>
              <p role="alert" className="type-body">
                We could not set up this account. Please contact us.
              </p>
            </section>
          )}
        </div>
      </main>
    </CustomerShell>
  );
}
