import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Check, Coins, Copy, Gift, Link2, Mail, MessageCircle, MessageSquare, Send, Share2, UtensilsCrossed, Users, type LucideIcon } from "lucide-react";
import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { coinsText } from "../../lib/coins/offer-text";
import type { MyCoins } from "../../lib/coins/service";
import { CARD } from "../home/parts";
import { CoinsPanel } from "./coins-panel";
import { IconTile, type Tint } from "./icon-tile";
import { FOCUS } from "./plan/day-strip";

/** Position in the entrance and bob sequences (styles.css). */
const at = (i: number) => ({ "--i": i }) as CSSProperties;
const never = () => () => {};
const TARGET = cn(FOCUS, "flex min-w-0 flex-col items-center gap-1.5 rounded-xl py-1 type-caption transition-transform active:scale-95");

function Target({ Icon, tint, label, href, onClick }: { Icon: LucideIcon; tint: Tint; label: string; href?: string; onClick?: () => void }) {
  const body = (
    <>
      <IconTile Icon={Icon} tint={tint} className="size-12 rounded-2xl" />
      <span className="w-full text-center text-balance">{label}</span>
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={TARGET}>{body}</a>
  ) : (
    <button type="button" onClick={onClick} className={TARGET}>{body}</button>
  );
}

function Rise({ i, className, children }: { i: number; className?: string; children: ReactNode }) {
  return (
    <section className={cn("rise-in", className)} style={at(i)}>
      {children}
    </section>
  );
}

export function ReferView({ coins, publicUrl }: { coins: MyCoins; publicUrl: string }) {
  const { code, referrerCoins, friendCoins } = coins;
  const link = new URL(`/r/${code}`, publicUrl).href;
  const [copied, setCopied] = useState<"code" | "link" | "failed" | null>(null);
  // The phone's own share sheet, where there is one.
  const canShare = useSyncExternalStore(never, () => "share" in navigator, () => false);
  const on = referrerCoins > 0 || friendCoins > 0;

  const text = `${friendCoins > 0 ? `Get ${coinsText(friendCoins)} on your first Gharka meal plan` : "Try Gharka meal plans"}: ${link}`;
  const enc = encodeURIComponent;
  const copy = (what: "code" | "link", value: string) =>
    navigator.clipboard.writeText(value).then(
      () => setCopied(what),
      () => setCopied("failed"),
    );

  const rewards = [
    { Icon: Gift, tint: "orange" as const, label: "You get", coins: referrerCoins },
    { Icon: Users, tint: "plum" as const, label: "Your friend gets", coins: friendCoins },
  ].filter((r) => r.coins > 0);
  const steps = [
    { Icon: Share2, tint: "blue" as const, title: "Share your code", body: "Send your link to a friend." },
    { Icon: UtensilsCrossed, tint: "green" as const, title: "They order", body: "They sign up with it and pay for their first plan." },
    { Icon: Coins, tint: "amber" as const, title: "Coins arrive", body: "Use them off your next meal plan." },
  ];

  return (
    <>
      <header className="rise-in flex items-center justify-between gap-4" style={at(0)}>
        <div>
          <p className="type-overline font-semibold text-brand">Refer</p>
          <h1 className="type-h2 font-bold">
            Share Gharka, <em className="text-brand">earn coins.</em>
          </h1>
        </div>
        <div aria-hidden className="relative shrink-0">
          <span className="bob grid size-16 place-items-center rounded-3xl bg-terracotta-tint text-terracotta">
            <Gift className="size-8" />
          </span>
          <span className="bob absolute -top-2 -left-3 grid size-7 place-items-center rounded-full bg-amber-tint text-amber-ink" style={at(1)}>
            <Coins className="size-4" />
          </span>
          <span className="bob absolute -right-2 -bottom-2 grid size-6 place-items-center rounded-full bg-tint text-brand" style={at(2)}>
            <Coins className="size-3.5" />
          </span>
        </div>
      </header>

      {on ? (
        <>
          <Rise i={1} className="grid grid-cols-2 gap-3">
            {rewards.map((r) => (
              <div key={r.label} className={cn(CARD, "flex flex-col gap-2 p-4")}>
                <IconTile Icon={r.Icon} tint={r.tint} />
                <p className="type-caption text-muted-foreground">{r.label}</p>
                <p className="type-h3 font-bold tabular-nums">{coinsText(r.coins)}</p>
              </div>
            ))}
          </Rise>

          <Rise i={2} className={cn(CARD, "flex flex-col gap-4 p-5")}>
            <h2 className="type-title font-semibold">Your referral code</h2>
            <div className="flex flex-col items-center gap-3 rounded-2xl bg-muted px-4 py-5">
              <p className="type-price font-bold tracking-[0.15em] break-all select-all">{code}</p>
              <Button type="button" size="sm" variant="outline" className="min-h-11 rounded-full px-4" onClick={() => copy("code", code)}>
                {copied === "code" ? <Check aria-hidden className="pop" /> : <Copy aria-hidden />}
                {copied === "code" ? "Code copied" : "Copy code"}
              </Button>
              <p className="type-caption break-all text-muted-foreground select-all">{link}</p>
            </div>
            <a href={`https://wa.me/?text=${enc(text)}`} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants(), "h-12 rounded-full")}>
              <MessageCircle aria-hidden />
              Share on WhatsApp
            </a>
            <div className={cn("grid gap-1", canShare ? "grid-cols-5" : "grid-cols-4")}>
              <Target Icon={MessageSquare} tint="green" label="Messages" href={`sms:?&body=${enc(text)}`} />
              <Target Icon={Mail} tint="orange" label="Email" href={`mailto:?subject=${enc("A meal plan treat from a friend")}&body=${enc(text)}`} />
              <Target Icon={Send} tint="blue" label="Telegram" href={`https://t.me/share/url?url=${enc(link)}&text=${enc(text.slice(0, text.lastIndexOf(": ")))}`} />
              <Target Icon={copied === "link" ? Check : Link2} tint="gray" label={copied === "link" ? "Copied" : "Copy link"} onClick={() => copy("link", link)} />
              {canShare ? <Target Icon={Share2} tint="plum" label="More" onClick={() => void navigator.share({ text }).catch(() => {})} /> : null}
            </div>
            <p role="status" className="type-caption text-muted-foreground empty:hidden">
              {copied === "failed" ? "Could not copy. Select the code or link above." : ""}
            </p>
          </Rise>

          <Rise i={3} className="flex flex-col gap-3">
            <h2 className="type-title font-semibold">How it works</h2>
            <ol className={cn(CARD, "flex flex-col gap-4 p-5")}>
              {steps.map((s, i) => (
                <li key={s.title} className="flex items-center gap-4">
                  <span className="pop" style={at(i + 4)}>
                    <IconTile Icon={s.Icon} tint={s.tint} />
                  </span>
                  <span className="flex flex-col">
                    <span className="type-body font-semibold">{s.title}</span>
                    <span className="type-body-s text-muted-foreground">{s.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Rise>
        </>
      ) : (
        <Rise i={1} className={cn(CARD, "p-5")}>
          <p className="type-body text-muted-foreground">Referral rewards are paused right now.</p>
        </Rise>
      )}

      <Rise i={4} className="flex flex-col gap-6">
        <h2 className="type-title font-semibold">Your coins</h2>
        <CoinsPanel coins={coins} publicUrl={publicUrl} share={false} />
      </Rise>
    </>
  );
}
