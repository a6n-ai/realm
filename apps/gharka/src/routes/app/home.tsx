import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { CARD, PAGE } from "../../components/home/parts";
import { CustomerShell, SignOutButton } from "../../components/subscribe/customer-shell";
import { MyPlans } from "../../components/subscribe/my-plans";
import { SignIn } from "../../components/subscribe/sign-in";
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
  const { me, publicUrl, siteKey } = Route.useLoaderData();
  const router = useRouter();
  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="deliveries">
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
            <SignOutButton />
          </section>
        ) : (
          <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-1">
              <h1 className="type-h2 font-bold">My plan</h1>
              <p className="type-body-s text-muted-foreground">{me.profile.name || me.email}</p>
            </div>
            <MyPlans plans={me.plans} planUrl={publicUrl} />
          </div>
        )}
      </main>
    </CustomerShell>
  );
}
