import { createFileRoute, redirect } from "@tanstack/react-router";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell, SignOutButton } from "../../components/subscribe/customer-shell";
import { MyPlans } from "../../components/subscribe/my-plans";
import { PlanScreen } from "../../components/subscribe/plan-screen";
import { getShell } from "../../lib/auth/shell.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { homeFn } from "../../lib/subscribe/me.fns";
import { currentPlan } from "../../lib/subscribe/plan-state";
import { HomePending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/home")({
  loader: async () => {
    const [shell, { me, detail }, urls] = await Promise.all([getShell(), homeFn(), getSiteUrls()]);
    if (shell?.organization || me.state === "staff") throw redirect({ to: "/app/staff" });
    // Only without a session: the login page sends a signed-in person straight back here.
    if (!shell) throw redirect({ to: "/app/login" });
    const current = me.state === "ok" ? currentPlan(me.plans) : undefined;
    return { me, current, detail, ...urls };
  },
  staleTime: 30_000,
  head: () => ({ meta: [{ title: "My plan - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: HomePending,
  component: HomePage,
});

function HomePage() {
  const { me, current, detail, publicUrl } = Route.useLoaderData();
  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="deliveries">
      <main data-page="app-home" className={`${PAGE} pt-2 pb-16`}>
        {me.state !== "ok" ? (
          <section className={`${CARD} mx-auto flex w-full max-w-lg flex-col gap-5 p-5 transition-opacity duration-200 sm:p-10 motion-reduce:transition-none starting:opacity-0`}>
            <h1 className="type-h2 font-bold">My plan</h1>
            <p role="alert" className="type-body">
              We could not set up this account. Please contact us.
            </p>
            <SignOutButton />
          </section>
        ) : (
          current && detail ? (
            <PlanScreen card={me.card} profile={me.profile} email={me.email} plans={me.plans} plan={current} detail={detail} publicUrl={publicUrl} />
          ) : (
            <MyPlans plans={me.plans} planUrl={publicUrl} />
          )
        )}
      </main>
    </CustomerShell>
  );
}
