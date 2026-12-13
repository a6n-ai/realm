import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { CARD, PAGE, SplitTitle } from "../../components/home/parts";
import { referralOfferFn } from "../../lib/coins/coins.fns";
import { coinsWorth } from "../../lib/coins/offer-text";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/refer/$code")({
  loader: async ({ params }) => {
    const [urls, offer] = await Promise.all([getSiteUrls(), referralOfferFn({ data: { code: params.code.slice(0, 32) } })]);
    if (!offer) throw redirect({ to: "/" });
    return { ...urls, offer };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const head = pageHead({ title: "You are invited - Gharka", description: "Home-style Indian meals delivered daily.", path: "/refer", publicUrl: loaderData.publicUrl });
    // It names a person: not for search results.
    return { ...head, meta: [...head.meta, { name: "robots", content: "noindex" }] };
  },
  component: Invited,
});

function Invited() {
  const { offer } = Route.useLoaderData();
  const { firstName, friendCoins, coinValueFils } = offer;
  return (
    <main className={cn(PAGE, "pb-16")}>
      <header className="max-w-3xl pt-6 lg:pt-12">
        <SplitTitle as="h1" lead={firstName ? `${firstName} invited you` : "You are invited"} rest="to Gharka" />
        <p className="mt-3 type-body text-muted-foreground">Home-style Indian food, delivered daily.</p>
      </header>
      <section className={cn(CARD, "mt-8 flex max-w-2xl flex-col gap-4 p-5 sm:p-7")}>
        <p className="type-body">
          {friendCoins > 0
            ? `Place your first order and get ${coinsWorth(friendCoins, coinValueFils)} off a later one, once the first is paid.`
            : "Build your plan and place your first order."}
        </p>
        <p className="type-body-s text-muted-foreground">Sign in on this device within 30 days so we know who invited you.</p>
        <Link to="/plan" className={cn(buttonVariants({ size: "lg" }), "h-12 self-start rounded-full px-6")}>
          Build your plan
        </Link>
      </section>
    </main>
  );
}
