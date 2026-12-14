import { Button, buttonVariants } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@foundry/ui/sheet";
import { Link, useRouter } from "@tanstack/react-router";
import { CalendarDays, Coins, Ellipsis, Gift, LifeBuoy, Plus, User, UtensilsCrossed } from "lucide-react";
import { type ReactNode, useState } from "react";
import wordmark from "../../assets/icons/wordmark.svg";
import { authClient } from "../../lib/auth/client";
import type { Me } from "../../lib/subscribe/me.fns";
import { PAGE } from "../home/parts";
import { customerTabs, type Tab } from "./tabs";

const TABS = {
  deliveries: { label: "Deliveries", to: "/app/home", Icon: CalendarDays },
  support: { label: "Support", to: "/app/support", Icon: LifeBuoy },
  // The referral link lives on the coins page.
  refer: { label: "Refer", to: "/app/coins", Icon: Gift },
  account: { label: "Account", to: "/app/account", Icon: User },
} as const;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-ring";
const PILL = cn(FOCUS, "inline-flex h-11 items-center rounded-full px-4 type-body-s font-semibold text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-primary");
const BAR_ITEM = cn(FOCUS, "flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full type-caption font-semibold text-muted-foreground aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary");
const ROW = cn(FOCUS, "flex min-h-14 items-center gap-3 border-b border-border type-title font-semibold last:border-b-0");

/** The signed-in app's bars. The public website keeps its own header. */
export function CustomerShell({ me, publicUrl, tab, children }: { me: Me; publicUrl: string; tab?: Tab; children: ReactNode }) {
  const [more, setMore] = useState(false);
  const tabs = customerTabs(me);
  const site = (path: string) => new URL(path, publicUrl).href;

  const items = (className: string, icons: boolean) =>
    tabs.map((key) => {
      const { label, to, Icon } = TABS[key];
      return (
        // The router only marks an exact match; a detail page lights its parent tab.
        <Link key={key} to={to} search={to === "/app/support" ? { order: undefined } : undefined} className={className} aria-current={tab === key ? "page" : undefined}>
          {icons ? <Icon aria-hidden className="size-5" /> : null}
          {label}
        </Link>
      );
    });

  const moreButton = (className: string, icon: boolean) => (
    <SheetTrigger render={<button type="button" className={className} />}>
      {icon ? <Ellipsis aria-hidden className="size-5" /> : null}
      More
    </SheetTrigger>
  );

  return (
    <Sheet side="bottom" open={more} onOpenChange={setMore}>
      <header>
        <div className={cn(PAGE, "flex h-16 items-center justify-between gap-3 md:h-20")}>
          <a href={site("/")} className={cn(FOCUS, "inline-flex min-h-11 items-center rounded-sm")}>
            <img src={wordmark} alt="Ghar Ka" width={150} height={44} />
          </a>
          {tabs.length ? (
            <>
              <nav aria-label="Primary" className="flex gap-1 max-md:hidden">
                {items(PILL, false)}
                {moreButton(PILL, false)}
              </nav>
              <div className="flex items-center gap-2">
                {me.state === "ok" && me.coins !== 0 ? (
                  <Link to="/app/coins" aria-label={`${me.coins} coins`} className={cn(FOCUS, "inline-flex h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 type-body-s font-semibold tabular-nums")}>
                    <Coins aria-hidden className="size-4" />
                    {me.coins}
                  </Link>
                ) : null}
                <Link to="/app/account" aria-label="Account" className={cn(FOCUS, "grid size-11 place-items-center rounded-full border border-border bg-card type-body font-semibold uppercase")}>
                  {me.state === "ok" ? (me.profile.name || me.email).charAt(0) : null}
                </Link>
              </div>
            </>
          ) : null}
        </div>
      </header>

      {/* Room under the page for the fixed bar and the menu button. */}
      <div className={tabs.length ? "pb-24 md:pb-16" : undefined}>{children}</div>

      {tabs.length ? (
        <>
          <a href={site("/menu")} aria-label="This week's menu" className={cn(FOCUS, buttonVariants(), "fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 size-14 rounded-full p-0 shadow-lg md:bottom-6 md:size-auto md:h-12 md:gap-2 md:px-5")}>
            <UtensilsCrossed aria-hidden className="size-5" />
            <span className="max-md:hidden">This week&apos;s menu</span>
          </a>
          <nav aria-label="Primary" className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 flex rounded-full border border-border bg-card p-1 shadow-lg md:hidden">
            {items(BAR_ITEM, true)}
            {moreButton(BAR_ITEM, true)}
          </nav>
        </>
      ) : null}

      <SheetContent>
        <SheetTitle className="px-5 pt-5 type-h4 font-semibold">More</SheetTitle>
        <nav aria-label="More" className="flex flex-col px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <a href={site("/menu")} className={ROW}>
            <UtensilsCrossed aria-hidden className="size-5" />
            Weekly menu
          </a>
          <a href={site("/plan")} className={ROW}>
            <Plus aria-hidden className="size-5" />
            New order
          </a>
          <Link to="/app/coins" className={ROW} onClick={() => setMore(false)}>
            <Coins aria-hidden className="size-5" />
            Coins
          </Link>
        </nav>
      </SheetContent>
    </Sheet>
  );
}

export function SignOutButton() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signOut() {
    setError(null);
    setPending(true);
    try {
      const res = await authClient.signOut().catch(() => ({ error: true }));
      if (res.error) {
        setError("Could not sign out. Try again.");
        return;
      }
      await router.invalidate();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" className="min-h-11 self-start rounded-full px-6" disabled={pending} onClick={signOut}>
        {pending ? "Signing out" : "Sign out"}
      </Button>
      {error ? (
        <p role="alert" className="type-caption text-destructive">
          {error}
        </p>
      ) : null}
    </>
  );
}
