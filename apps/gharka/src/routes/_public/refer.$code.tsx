import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { PAGE } from "../../components/home/parts";
import { SharedPlates, tag } from "../../components/refer/parts";
import { referralOfferFn } from "../../lib/coins/coins.fns";
import { coinsAed } from "../../lib/coins/offer-text";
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
    <main data-page="public-refer-invited" className={cn(PAGE, "pb-16")}>
      <section className="grid items-center gap-8 overflow-hidden rounded-[2rem] bg-brand px-6 py-8 text-cream lg:grid-cols-2 lg:gap-12 lg:px-16 lg:py-14">
        <div className="flex flex-col items-start gap-5">
          <h1 className="type-display-m font-bold text-balance break-words text-cream sm:type-display">{firstName ? `${firstName} invited you` : "You are invited"}</h1>
          <p className="type-body">
            {friendCoins > 0 ? `Home-style Indian food, and ${coinsAed(friendCoins, coinValueFils)} off a later order.` : "Home-style Indian food, delivered daily."}
          </p>
          <Link to="/plan" className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full bg-cream px-6 text-ink hover:bg-cream/90")}>
            Build your plan
          </Link>
        </div>
        <SharedPlates first={null} second={tag(friendCoins, coinValueFils, "for you")} />
      </section>
      <p className="mx-auto max-w-md pt-6 text-center type-body-s text-muted-foreground">
        {friendCoins > 0 && "Your coins arrive once your first order is paid. "}Sign in on this device within 30 days, so we know who invited you.
      </p>
    </main>
  );
}
