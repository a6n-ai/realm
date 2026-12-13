import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { CARD, PAGE, SplitTitle } from "../../components/home/parts";
import { referralOfferFn } from "../../lib/coins/coins.fns";
import { coinsWorth } from "../../lib/coins/offer-text";
import { breadcrumbs, pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/refer/")({
  loader: async () => {
    const [urls, offer] = await Promise.all([getSiteUrls(), referralOfferFn({ data: {} })]);
    if (!offer) throw redirect({ to: "/" });
    return { ...urls, offer };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const head = pageHead({ title: "Refer a friend - Gharka", description: "Share Gharka with a friend and earn coins off your meal plan.", path: "/refer", publicUrl: loaderData.publicUrl });
    return { ...head, scripts: [breadcrumbs(loaderData.publicUrl, [["Home", "/"], ["Refer a friend", "/refer"]])] };
  },
  component: Refer,
});

function Refer() {
  const { offer, appUrl } = Route.useLoaderData();
  const { referrerCoins, friendCoins, coinValueFils } = offer;
  return (
    <main className={cn(PAGE, "pb-16")}>
      <header className="max-w-3xl pt-6 lg:pt-12">
        <SplitTitle as="h1" lead="Refer a friend" rest="to Gharka" />
        <p className="mt-3 type-body text-muted-foreground">Coins come off the price of a meal plan.</p>
      </header>
      <section className={cn(CARD, "mt-8 flex max-w-2xl flex-col gap-4 p-5 sm:p-7")}>
        <ul className="flex list-disc flex-col gap-2 pl-5 type-body">
          <li>Sign in and share your link.</li>
          {friendCoins > 0 && <li>Your friend gets {coinsWorth(friendCoins, coinValueFils)} when their first order is paid.</li>}
          {referrerCoins > 0 && <li>You get {coinsWorth(referrerCoins, coinValueFils)} when your friend's first order is paid.</li>}
        </ul>
        {/* A plain anchor: sign-in and the link live on the app host. */}
        <a href={new URL("/coins", appUrl).href} className={cn(buttonVariants({ size: "lg" }), "h-12 self-start rounded-full px-6")}>
          Sign in to get your link
        </a>
      </section>
    </main>
  );
}
