import { buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { PAGE } from "../../components/home/parts";
import { SharedPlates, Steps, tag } from "../../components/refer/parts";
import { referralOfferFn } from "../../lib/coins/coins.fns";
import { coinsAed } from "../../lib/coins/offer-text";
import { pageHead } from "../../lib/site";
import { getSiteUrls } from "../../lib/site.fns";

export const Route = createFileRoute("/_public/refer/$code")({
  // Checked before any loader starts: a redirect thrown from a loader ends the request while the layout loader is still running.
  beforeLoad: async ({ params }) => {
    const offer = await referralOfferFn({ data: { code: params.code.slice(0, 32) } });
    if (!offer) throw redirect({ to: "/" });
    return { offer };
  },
  loader: async ({ context }) => ({ ...(await getSiteUrls()), offer: context.offer }),
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const head = pageHead({ title: "You are invited - Gharka", description: "Home-style Indian meals delivered daily.", path: "/refer", publicUrl: loaderData.publicUrl });
    // It names a person: not for search results.
    return { ...head, meta: [...head.meta, { name: "robots", content: "noindex" }] };
  },
  component: Invited,
});

/** The cookie from the share link lasts 30 days, and only on the device that opened it. */
const steps = (gets: boolean) => [
  { title: "Build your plan", body: "Pick your meals and your days." },
  { title: "Sign in on this device", body: "Within 30 days, so we know who invited you." },
  ...(gets ? [{ title: "Coins arrive", body: "When your first order is paid in full." }] : []),
];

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
          <Link to="/plan" data-cta className={cn(buttonVariants({ size: "lg" }), "h-12 rounded-full bg-cream px-6 text-ink hover:bg-cream/90")}>
            Build your plan
          </Link>
        </div>
        <SharedPlates eager first={null} second={tag(friendCoins, coinValueFils, "for you")} />
      </section>
      <Steps id="invited-how" steps={steps(friendCoins > 0)} />
    </main>
  );
}
