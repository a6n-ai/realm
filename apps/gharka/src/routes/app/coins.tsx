import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { CARD, PAGE } from "../../components/home/parts";
import { PageHeader } from "../../components/subscribe/page-header";
import { SignIn } from "../../components/subscribe/sign-in";
import { getShell } from "../../lib/auth/shell.fns";
import { getSignUpConfigFn } from "../../lib/auth/sign-up.fns";
import { myCoinsFn } from "../../lib/coins/coins.fns";
import { coinsText } from "../../lib/coins/offer-text";
import type { MyCoins } from "../../lib/coins/service";
import { formatAed } from "../../lib/plan-builder";
import { getSiteUrls } from "../../lib/site.fns";
import { meFn } from "../../lib/subscribe/me.fns";

const WORDS: Record<string, string> = {
  earn: "Earned on an order",
  ref_referrer: "Reward for referring a friend",
  ref_friend: "Welcome reward from your invite",
  spend: "Used on an order",
  give: "Added by Gharka",
  take: "Removed by Gharka",
  earn_back: "Order reward taken back",
  ref_referrer_back: "Referral reward taken back",
  ref_friend_back: "Welcome reward taken back",
  spend_back: "Returned from a cancelled order",
};
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" });

export const Route = createFileRoute("/app/coins")({
  beforeLoad: async () => {
    const shell = await getShell();
    if (shell?.organization) throw redirect({ to: "/app/staff" });
  },
  loader: async () => {
    // meFn links the account first, and tells signed out from an account that cannot be set up.
    const [me, urls, config] = await Promise.all([meFn(), getSiteUrls(), getSignUpConfigFn()]);
    if (me.state === "staff") throw redirect({ to: "/app/staff" });
    const coins = me.state === "ok" ? await myCoinsFn() : null;
    return { state: me.state, coins, ...urls, siteKey: config.siteKey };
  },
  head: () => ({ meta: [{ title: "My coins - Gharka" }, { name: "robots", content: "noindex" }] }),
  component: CoinsPage,
});

const BOX = `${CARD} flex w-full flex-col gap-5 p-5 sm:p-8`;

function CoinsPage() {
  const { state, coins, publicUrl, appUrl, siteKey } = Route.useLoaderData();
  const router = useRouter();
  return (
    <>
      <PageHeader publicUrl={publicUrl} appUrl={appUrl} />
      <main data-page="app-coins" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          {state === "signed_out" ? (
            <section className={BOX}>
              <h1 className="type-h2 font-bold">Sign in to see your coins</h1>
              <SignIn siteKey={siteKey} onDone={() => router.invalidate()} />
            </section>
          ) : coins ? (
            <Coins coins={coins} publicUrl={publicUrl} />
          ) : (
            <section className={BOX}>
              <h1 className="type-h2 font-bold">My coins</h1>
              <p role="alert" className="type-body">
                We could not set up this account. Please contact us.
              </p>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function Coins({ coins, publicUrl }: { coins: MyCoins; publicUrl: string }) {
  const { balance, valueAed, code, entries, referrerCoins, friendCoins } = coins;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="type-h2 font-bold">My coins</h1>
        <Link to="/app/home" className={cn(buttonVariants({ variant: "ghost" }), "min-h-11 rounded-full px-6")}>
          My plan
        </Link>
      </div>
      <section className={BOX}>
        <p className="type-price font-bold tabular-nums">{coinsText(balance)}</p>
        <p className="type-body text-muted-foreground">Worth {formatAed(valueAed)} off a meal plan.</p>
      </section>
      {referrerCoins > 0 || friendCoins > 0 ? <Share link={new URL(`/r/${code}`, publicUrl).href} referrerCoins={referrerCoins} friendCoins={friendCoins} /> : null}
      <section className={BOX}>
        <h2 className="type-title font-semibold">History</h2>
        {entries.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-4 py-3">
                <span className="flex flex-col">
                  <span className="type-body-s font-medium">{WORDS[e.kind] ?? "Coins"}</span>
                  <span className="type-caption text-muted-foreground">{day.format(e.createdAt)}</span>
                </span>
                <span className="type-label font-medium tabular-nums">{e.coins > 0 ? `+${e.coins}` : e.coins}</span>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className="type-body text-muted-foreground">No coins yet.</p>
            <a href={new URL("/plan", publicUrl).href} className={cn(buttonVariants({ variant: "outline" }), "min-h-11 self-start rounded-full px-6")}>
              Build a plan
            </a>
          </>
        )}
      </section>
    </>
  );
}

function Share({ link, referrerCoins, friendCoins }: { link: string; referrerCoins: number; friendCoins: number }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <section className={BOX}>
      <h2 className="type-title font-semibold">Refer a friend</h2>
      <p className="type-body text-muted-foreground">
        {[referrerCoins > 0 && `You get ${coinsText(referrerCoins)}`, friendCoins > 0 && `your friend gets ${coinsText(friendCoins)}`].filter(Boolean).join(" and ")} when their first order is paid.
      </p>
      <p className="break-all rounded-md border border-border bg-background px-3 py-2 type-body-s select-all">{link}</p>
      <Button
        type="button"
        className="min-h-11 self-start rounded-full px-6"
        onClick={() =>
          navigator.clipboard.writeText(link).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        Copy link
      </Button>
      <p role="status" className="type-caption text-muted-foreground">
        {copied === null ? "" : copied ? "Link copied" : "Could not copy. Select the link and copy it."}
      </p>
    </section>
  );
}
