import { createFileRoute, redirect } from "@tanstack/react-router";
import { PAGE } from "../../components/home/parts";
import { BOX } from "../../components/subscribe/coins-panel";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { ReferView } from "../../components/subscribe/refer-view";
import { getShell } from "../../lib/auth/shell.fns";
import { myCoinsFn } from "../../lib/coins/coins.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn } from "../../lib/subscribe/me.fns";
import { CoinsPending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/coins")({
  loader: async () => {
    // meFn links the account first, and tells signed out from an account that cannot be set up.
    const [shell, me, urls] = await Promise.all([getShell(), meFn(), getSiteUrls()]);
    if (shell?.organization || me.state === "staff") throw redirect({ to: "/app/staff" });
    if (!shell) throw redirect({ to: "/app/login", search: { redirect: "/app/coins" } });
    const coins = me.state === "ok" ? await myCoinsFn() : null;
    return { me, coins, ...urls };
  },
  // Opens from the cache; a save or a refresh reloads it.
  staleTime: 60_000,
  head: () => ({ meta: [{ title: "Refer a friend - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: CoinsPending,
  component: CoinsPage,
});

function CoinsPage() {
  const { me, coins, publicUrl } = Route.useLoaderData();
  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="refer">
      <main data-page="app-coins" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          {coins ? (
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
