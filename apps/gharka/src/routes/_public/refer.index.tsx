import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { PAGE } from "../../components/home/parts";
import { SharedPlates, tag } from "../../components/refer/parts";
import { referralOfferFn } from "../../lib/coins/coins.fns";
import { coinsAed, coinsText, referHeadline } from "../../lib/coins/offer-text";
import type { ReferralOffer } from "../../lib/coins/service";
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

const STEPS = [
  { title: "Share your link", body: "You get your own link when you sign in." },
  { title: "Your friend joins", body: "They sign in within 30 days, on the same device." },
  { title: "Coins arrive", body: "When their first order is paid in full." },
];

/** Each line is a rule the coins code keeps (lib/coins/service.ts). */
function rules({ referrerCoins, friendCoins, coinValueFils, coinMaxPct, maxPerReferrer }: ReferralOffer) {
  const coins = referrerCoins || friendCoins;
  return [
    ["What coins are worth", `${coinsText(coins)} take ${coinsAed(coins, coinValueFils)} off a meal plan.`],
    ["How much they can pay", `Up to ${coinMaxPct}% of a plan.`],
    ["Who counts as a friend", "Someone new, with no paid or running order yet."],
    ["If their order is cancelled", "The coins it earned are taken back."],
    ...(maxPerReferrer !== null && referrerCoins > 0 ? [["How many friends", `You earn coins for up to ${maxPerReferrer}.`]] : []),
    ["Cash", "Coins only come off plans. They are not money."],
  ];
}

function Refer() {
  const { offer, appUrl } = Route.useLoaderData();
  const link = new URL("/coins", appUrl).href;
  return (
    <main data-page="public-refer" className={cn(PAGE, "pb-16")}>
      <section className="grid items-center gap-8 overflow-hidden rounded-[2rem] bg-brand px-6 py-8 text-cream lg:grid-cols-2 lg:gap-12 lg:px-16 lg:py-14">
        <div className="flex flex-col items-start gap-5">
          <h1 className="type-display-m font-bold text-balance break-words text-cream sm:type-display">{referHeadline(offer)}</h1>
          <p className="type-body">Coins off meal plans, once your friend's first order is paid.</p>
          {/* A plain anchor: sign-in and the link live on the app host. */}
          <a href={link} className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full bg-cream px-6 text-ink hover:bg-cream/90")}>
            Get your link
          </a>
        </div>
        <SharedPlates first={tag(offer.referrerCoins, offer.coinValueFils, "for you")} second={tag(offer.friendCoins, offer.coinValueFils, "for them")} />
      </section>

      <section aria-labelledby="refer-how" className="pt-14 lg:pt-24">
        <h2 id="refer-how" className="type-h2 font-bold">How it works</h2>
        <ol className="mt-6 grid gap-5 md:grid-cols-3 md:gap-10">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-5 border-t border-border pt-5 md:flex-col md:gap-3">
              <span aria-hidden className="w-8 type-display-m font-light text-brand tabular-nums">{i + 1}</span>
              <div>
                <h3 className="type-title font-semibold">{s.title}</h3>
                <p className="mt-1 type-body-s text-muted-foreground">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="refer-rules" className="pt-14 lg:grid lg:grid-cols-[1fr_2fr] lg:gap-12 lg:pt-24">
        <h2 id="refer-rules" className="type-h2 font-bold">Good to know</h2>
        <dl className="mt-5 border-t border-border lg:mt-0">
          {rules(offer).map(([term, rule]) => (
            <div key={term} className="grid gap-1 border-b border-border py-4 sm:grid-cols-[14rem_minmax(0,1fr)] sm:gap-6">
              <dt className="type-label font-semibold">{term}</dt>
              <dd className="type-body-s text-muted-foreground">{rule}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
