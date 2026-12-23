import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";
import { coinsText } from "../../lib/coins/offer-text";
import type { MyCoins } from "../../lib/coins/service";
import { formatAed, formatDay, fromIso } from "../../lib/plan-builder";
import { CARD } from "../home/parts";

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

export const BOX = `${CARD} flex w-full flex-col gap-5 p-5 sm:p-8`;

export function CoinsPanel({ coins, publicUrl, share = true }: { coins: MyCoins; publicUrl: string; share?: boolean }) {
  const { balance, valueAed, code, entries, referrerCoins, friendCoins, pending } = coins;
  return (
    <>
      <section className={BOX}>
        <p className="type-price font-bold tabular-nums">{coinsText(balance)}</p>
        <p className="type-body text-muted-foreground">Worth {formatAed(valueAed)} off a meal plan.</p>
      </section>
      {pending.length ? (
        <section className={BOX} aria-labelledby="coins-waiting">
          <h2 id="coins-waiting" className="type-title font-semibold">
            Waiting for payment
          </h2>
          <p className="type-body-s text-muted-foreground">These arrive when the order is paid. They are not in your balance yet.</p>
          <ul className="flex flex-col divide-y divide-border">
            {pending.map((p) => (
              <li key={p.orderId} className="flex items-center justify-between gap-4 py-3">
                <span className="flex min-w-0 flex-col">
                  <span className="type-body-s font-medium">{p.planName}</span>
                  <span className="type-caption text-muted-foreground">{`Starts ${formatDay(fromIso(p.startDate))}`}</span>
                </span>
                <span className="type-label font-medium tabular-nums text-muted-foreground">{`+${p.coins}`}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {share && (referrerCoins > 0 || friendCoins > 0) ? <Share link={new URL(`/r/${code}`, publicUrl).href} referrerCoins={referrerCoins} friendCoins={friendCoins} /> : null}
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
      <div className="flex items-center gap-2 rounded-md border border-border bg-background py-1 pr-1 pl-3">
        <p className="min-w-0 flex-1 truncate type-body-s select-all">{link}</p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="shrink-0 rounded-full px-3"
          onClick={() =>
            navigator.clipboard.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p role="status" className="type-caption text-muted-foreground empty:hidden">
        {copied === false ? "Could not copy. Select the link and copy it." : ""}
      </p>
    </section>
  );
}
