import { createFileRoute, redirect } from "@tanstack/react-router";
import { PAGE } from "../../components/home/parts";
import { AccountView, type Section, SECTIONS } from "../../components/subscribe/account/account-view";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { getShell } from "../../lib/auth/shell.fns";
import { getSiteUrls } from "../../lib/site.fns";
import { myAddressesFn, myMarketingFn } from "../../lib/subscribe/account/account.fns";
import { meFn } from "../../lib/subscribe/me.fns";
import { AccountPending } from "../../components/subscribe/pending";

export const Route = createFileRoute("/app/account")({
  validateSearch: (s: Record<string, unknown>): { section?: Section } => ({ section: SECTIONS.find((x) => x === s.section) }),
  loader: async ({ location }) => {
    // The first visit is what links the account to its record, so the reads below wait for meFn; the shell check does not.
    const [shell, me] = await Promise.all([getShell(), meFn()]);
    if (!shell) throw redirect({ to: "/app/login", search: { redirect: location.href } });
    if (shell.organization) throw redirect({ to: "/app/staff" });
    // An account we could not link: the plan page explains it.
    if (me.state !== "ok") throw redirect({ to: "/app/home" });
    const [addresses, marketing, urls] = await Promise.all([myAddressesFn(), myMarketingFn(), getSiteUrls()]);
    return { me, addresses, marketing, passwordSet: shell.user.passwordSet, ...urls };
  },
  // Opens from the cache; a save or a refresh reloads it.
  staleTime: 300_000,
  head: () => ({ meta: [{ title: "Account - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: AccountPending,
  component: AccountPage,
});

function AccountPage() {
  const { me, addresses, marketing, passwordSet, publicUrl } = Route.useLoaderData();
  const { section } = Route.useSearch();

  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="account">
      <main data-page="app-account" className={`${PAGE} pt-2 pb-16`}>
        <AccountView me={me} addresses={addresses} marketing={marketing} passwordSet={passwordSet} section={section} />
      </main>
    </CustomerShell>
  );
}
