import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import heroThali from "../../assets/home/hero-thali-640.webp";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell, SignOutButton } from "../../components/subscribe/customer-shell";
import { MyPlans } from "../../components/subscribe/my-plans";
import { PlanScreen } from "../../components/subscribe/plan-screen";
import { SignIn } from "../../components/subscribe/sign-in";
import { getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn, myDeliveriesFn } from "../../lib/subscribe/me.fns";
import { HomePending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/home")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (shell?.organization) throw redirect({ to: "/app/staff" });
  },
  loader: async () => {
    const [me, urls, config] = await Promise.all([meFn(), getSiteUrls(), getSignUpConfigFn()]);
    if (me.state === "staff") throw redirect({ to: "/app/staff" });
    // The running plan opens first, else the newest one.
    const current = me.state === "ok" ? (me.plans.find((p) => p.status === "active") ?? me.plans[0]) : undefined;
    const detail = current ? await myDeliveriesFn({ data: { orderId: current.id } }) : null;
    return { me, current, detail, ...urls, siteKey: config.siteKey };
  },
  head: () => ({ meta: [{ title: "My plan - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: HomePending,
  component: HomePage,
});

function HomePage() {
  const { me, current, detail, publicUrl, siteKey } = Route.useLoaderData();
  const router = useRouter();
  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="deliveries">
      <main data-page="app-home" className={`${PAGE} pt-2 ${me.state === "signed_out" ? "pb-4 sm:pb-16" : "pb-16"}`}>
        {me.state === "signed_out" ? (
          <section className="mx-auto flex min-h-[calc(100dvh-5.5rem-1px)] w-full max-w-md flex-col items-center gap-4 sm:gap-6 text-center transition-opacity duration-200 motion-reduce:transition-none starting:opacity-0 sm:min-h-0 sm:rounded-3xl sm:bg-card sm:p-10 sm:shadow-plate">
            <img src={heroThali} alt="" width={640} height={640} className="h-[clamp(0px,calc(100svh-34rem),14rem)] w-auto max-w-full" />
            <div className="flex flex-col gap-2">
              <h1 className="type-h2 font-bold">Welcome back</h1>
              <p className="type-body-s text-muted-foreground">Sign in to see your plan.</p>
            </div>
            <div className="w-full text-left">
              <SignIn siteKey={siteKey} askName={false} onDone={() => router.invalidate()} />
            </div>
            <p className="mt-auto type-body-s text-muted-foreground">
              New here?{" "}
              <a href={new URL("/plan", publicUrl).href} className="font-semibold text-foreground underline underline-offset-4">
                Choose a plan
              </a>
            </p>
          </section>
        ) : me.state === "conflict" ? (
          <section className={`${CARD} mx-auto flex w-full max-w-lg flex-col gap-5 p-5 transition-opacity duration-200 sm:p-10 motion-reduce:transition-none starting:opacity-0`}>
            <h1 className="type-h2 font-bold">My plan</h1>
            <p role="alert" className="type-body">
              We could not set up this account. Please contact us.
            </p>
            <SignOutButton />
          </section>
        ) : (
          current && detail ? (
            <PlanScreen name={me.profile.name} plans={me.plans} plan={current} detail={detail} />
          ) : (
            <MyPlans plans={me.plans} planUrl={publicUrl} />
          )
        )}
      </main>
    </CustomerShell>
  );
}
