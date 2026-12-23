import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { getRouteApi, Link } from "@tanstack/react-router";
import dalTadka from "../../assets/plates/dal-tadka.webp";
import palakPaneer from "../../assets/plates/palak-paneer.webp";
import { coinsAed, referHeadline } from "../../lib/coins/offer-text";
import { CARD, Plate } from "../home/parts";

type Tag = { amount: string; who: string } | null;
const SLIDE = "motion-safe:transition-[translate,rotate] motion-safe:duration-700 motion-safe:ease-out";

/** The amount a side gets, or nothing when that side gets nothing. */
export const tag = (coins: number, coinValueFils: number, who: string): Tag => (coins > 0 ? { amount: coinsAed(coins, coinValueFils), who } : null);

/** Two plates pulled up to one table, each tagged with what its side gets. */
export function SharedPlates({ first, second, eager, className }: { first: Tag; second: Tag; eager?: boolean; className?: string }) {
  return (
    <div className={cn("relative mx-auto aspect-[5/4] w-full max-w-72 sm:max-w-md", className)}>
      <div className={cn("absolute top-0 left-0 w-[62%] motion-safe:starting:-translate-x-8 motion-safe:starting:-rotate-12", SLIDE)}>
        <Plate src={dalTadka} eager={eager} className="w-full" />
        <CoinTag tag={first} className="top-0 left-0" />
      </div>
      <div className={cn("absolute right-0 bottom-0 w-[62%] motion-safe:starting:translate-x-8 motion-safe:starting:rotate-12", SLIDE)}>
        <Plate src={palakPaneer} eager={eager} className="w-full" />
        <CoinTag tag={second} className="right-0 bottom-0" />
      </div>
    </div>
  );
}

function CoinTag({ tag, className }: { tag: Tag; className: string }) {
  if (!tag) return null;
  return (
    <p className={cn("absolute grid size-24 place-content-center rounded-full bg-cream text-center text-ink shadow-plate sm:size-28", className)}>
      <span className="type-title font-bold tabular-nums sm:type-h3">{tag.amount}</span>
      <span className="type-caption">{tag.who}</span>
    </p>
  );
}

export function Steps({ id, steps }: { id: string; steps: { title: string; body: string }[] }) {
  return (
    <section aria-labelledby={id} className="pt-14 lg:pt-24">
      <h2 id={id} className="type-h2 font-bold">How it works</h2>
      <ol className="mt-6 grid gap-5 md:grid-cols-3 md:gap-10">
        {steps.map((s, i) => (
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
  );
}

/** The home page's way in to /refer. Nothing while the program is off. */
export function ReferBand() {
  const { offer } = getRouteApi("/_public").useLoaderData();
  if (!offer) return null;
  return (
    <section aria-labelledby="home-refer" className="pt-14 lg:pt-24">
      <div className={cn(CARD, "grid items-center gap-6 overflow-hidden px-6 py-8 sm:grid-cols-2 lg:px-18")}>
        <div className="flex flex-col items-start gap-3">
          <h2 id="home-refer" className="type-h2 font-bold text-balance sm:type-h1">{referHeadline(offer)}</h2>
          <p className="type-body text-muted-foreground">Invite a friend to home-style food.</p>
          <Link to="/refer" data-cta className={cn(buttonVariants({ size: "lg" }), "mt-2 h-12 rounded-full px-6")}>
            Refer a friend
          </Link>
        </div>
        <SharedPlates first={tag(offer.referrerCoins, offer.coinValueFils, "for you")} second={tag(offer.friendCoins, offer.coinValueFils, "for them")} className="sm:max-w-sm" />
      </div>
    </section>
  );
}
