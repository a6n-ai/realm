import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { initials } from "@foundry/ui/initials";
import { Sheet, SheetContent, SheetTitle } from "@foundry/ui/sheet";
import { Link, useRouter } from "@tanstack/react-router";
import { CalendarDays, ChevronRight, Coins, Ellipsis, Gift, LifeBuoy, type LucideIcon, Monitor, Moon, Plus, RefreshCw, Sun, User, UtensilsCrossed, Wallet } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import wordmark from "../../assets/icons/wordmark.svg";
import { authClient } from "../../lib/auth/client";
import type { Me } from "../../lib/subscribe/me.fns";
import { APP_THEME_KEY, applyAppTheme, isThemePref, type ThemePref } from "../../lib/theme";
import { PAGE } from "../home/parts";
import { useRefreshOn } from "../tickets/live";
import { IconTile, type Tint } from "./icon-tile";
import { CustomerBell } from "./notification-bell";
import { forgetShell, rememberShell } from "./loading";
import { useSupportUnread } from "./support/unread";
import { customerTabs, type Tab } from "./tabs";
import { useSheetSide } from "./use-sheet";

const TABS = {
  deliveries: { label: "Deliveries", to: "/app/home", Icon: CalendarDays },
  support: { label: "Support", to: "/app/support", Icon: LifeBuoy },
  // The referral link lives on the coins page.
  refer: { label: "Refer", to: "/app/coins", Icon: Gift },
  account: { label: "Account", to: "/app/account", Icon: User },
} as const;

const THEMES: { id: ThemePref; label: string; Icon: LucideIcon }[] = [
  { id: "light", label: "Light", Icon: Sun },
  { id: "system", label: "Auto", Icon: Monitor },
  { id: "dark", label: "Dark", Icon: Moon },
];

const FOCUS = "focus-visible:outline-2 focus-visible:outline-ring";
const PILL = cn(FOCUS, "inline-flex h-11 items-center gap-1 rounded-full px-4 type-body-s font-semibold text-muted-foreground transition-colors duration-200 hover:text-foreground aria-[current=page]:bg-tint aria-[current=page]:text-brand");
const BAR_ITEM = cn(FOCUS, "relative z-10 flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full type-caption font-semibold text-muted-foreground transition-[height,color] duration-300 ease-soft aria-[current=page]:text-brand motion-reduce:transition-none");

const EMPTY_REPLIES: Record<string, number> = {};

function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span aria-hidden className={cn("grid min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[11px] font-bold leading-[18px] text-brand-foreground tabular-nums", className)}>
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** The bar shrinks while reading down and comes back on the way up. */
function useScrollState() {
  const [state, setState] = useState({ scrolled: false, compact: false });
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setState((s) => {
        const compact = y > last + 8 && y > 120 ? true : y < last - 8 || y < 120 ? false : s.compact;
        const scrolled = y > 4;
        if (Math.abs(y - last) > 8) last = y;
        return s.compact === compact && s.scrolled === scrolled ? s : { scrolled, compact };
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    // A reload can restore the page already scrolled, with no scroll event to say so.
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return state;
}

/** The signed-in app's bars. The public website keeps its own header. */
export function CustomerShell({ me, publicUrl, tab, children }: { me: Me; publicUrl: string; tab?: Tab | "menu"; children: ReactNode }) {
  const side = useSheetSide();
  const [more, setMore] = useState(false);
  const [tapped, setTapped] = useState<Tab | null>(null);
  const { scrolled, compact } = useScrollState();
  const tabs = customerTabs(me);
  const unread = useSupportUnread(me.state === "ok" ? me.supportReplies : EMPTY_REPLIES);
  useRefreshOn(me.state === "ok" ? `notify:${me.userId}` : null);
  useEffect(() => rememberShell(me, publicUrl), [me, publicUrl]);
  // The plan to offer again: the running one, else the newest.
  const renew = me.state === "ok" ? (me.plans.find((p) => p.status === "active") ?? me.plans[0])?.renew : undefined;
  const site = (path: string) => new URL(path, publicUrl).href;
  // The tapped tab lights at once, ahead of the route.
  const lit = tapped ?? (tab === "menu" ? "more" : tab);
  const order = [...tabs, "more"] as const;
  const litAt = order.indexOf(lit as Tab);
  const pill = useRef<HTMLSpanElement>(null);
  const lastAt = useRef(litAt);

  useLayoutEffect(() => {
    const el = pill.current;
    const from = lastAt.current;
    lastAt.current = litAt;
    if (!el || from < 0 || litAt < 0 || from === litAt || !el.animate) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const at = (i: number, stretch = 1) => `translateX(${i * 100}%) scaleX(${stretch})`;
    el.animate([{ transform: at(from) }, { transform: at(Math.min(from, litAt), Math.abs(litAt - from) + 1), offset: 0.45 }, { transform: at(litAt) }], {
      duration: 420,
      easing: "cubic-bezier(0.34,1.3,0.64,1)",
    });
  }, [litAt]);

  const barHeight = compact ? "h-10" : "h-14";
  const linkProps = (key: Tab) => ({
    to: TABS[key].to,
    preload: "intent" as const,
    search: key === "support" ? { order: undefined } : undefined,
    onClick: () => setTapped(key),
    "aria-current": lit === key ? ("page" as const) : undefined,
    "aria-label": key === "support" && unread > 0 ? `Support, ${unread} unread` : undefined,
  });

  return (
    <>
      <header className={cn("sticky top-0 z-30 border-b transition-[background-color,border-color] duration-200", scrolled ? "c-glass border-border" : "border-transparent")}>
        <div className={cn(PAGE, "flex h-16 items-center justify-between gap-3 md:h-20")}>
          <a href={site("/")} className={cn(FOCUS, "inline-flex min-h-11 items-center rounded-sm")}>
            <img src={wordmark} alt="Ghar Ka" width={150} height={44} />
          </a>
          {tabs.length ? (
            <>
              <nav aria-label="Primary" className="flex gap-1 max-md:hidden">
                {tabs.map((key) => (
                  <Link key={key} {...linkProps(key)} className={cn(PILL, key === "support" && "gap-1.5")}>
                    {TABS[key].label}
                    {key === "support" ? <UnreadBadge count={unread} /> : null}
                  </Link>
                ))}
                <button type="button" className={PILL} aria-haspopup="dialog" aria-current={lit === "more" ? "page" : undefined} onClick={() => setMore(true)}>More</button>
              </nav>
              <div className="flex items-center gap-2">
                {me.state === "ok" ? <CustomerBell userId={me.userId} /> : null}
                {me.state === "ok" ? (
                  <Link to="/app/finances" search={{ tab: "coins" }} aria-label={`Wallet, ${me.coins} coins`} className={cn(FOCUS, "inline-flex h-11 items-center gap-1.5 rounded-full bg-terracotta-tint px-4 type-body-s font-semibold tabular-nums")}>
                    <Wallet aria-hidden className="size-4 text-terracotta" />
                    {me.coins || "Wallet"}
                  </Link>
                ) : null}
                <Link to="/app/account" aria-label="Account" className={cn(FOCUS, "grid size-11 place-items-center rounded-full bg-brand type-body font-semibold uppercase text-brand-foreground")}>
                  {me.state === "ok" ? initials(me.profile.name || me.email) : null}
                </Link>
              </div>
            </>
          ) : null}
        </div>
      </header>

      {/* Room under the page for the fixed bar. */}
      <div className={tabs.length ? "pb-24 md:pb-16" : undefined} style={{ "--tabbar-h": compact ? "3rem" : "4rem" } as CSSProperties}>
        {children}
      </div>

      {tabs.length ? (
        <>
          <nav aria-label="Primary" className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 rounded-full c-liquid p-1 md:hidden">
            <div className="relative flex">
              <span ref={pill} aria-hidden className={cn("absolute inset-y-0 left-0 rounded-full bg-tint", litAt < 0 && "hidden")} style={{ width: `${100 / order.length}%`, transform: `translateX(${Math.max(litAt, 0) * 100}%)` }} />
              {tabs.map((key) => {
                const { label, Icon } = TABS[key];
                return (
                  <Link key={key} {...linkProps(key)} className={cn(BAR_ITEM, barHeight)}>
                    <span className="relative">
                      <Icon aria-hidden className="size-5" />
                      {key === "support" ? <UnreadBadge count={unread} className="absolute -right-2.5 -top-1.5" /> : null}
                    </span>
                    <span className={compact ? "sr-only" : undefined}>{label}</span>
                  </Link>
                );
              })}
              <button type="button" className={cn(BAR_ITEM, barHeight)} aria-haspopup="dialog" aria-current={lit === "more" ? "page" : undefined} onClick={() => setMore(true)}>
                <Ellipsis aria-hidden className="size-5" />
                <span className={compact ? "sr-only" : undefined}>More</span>
              </button>
            </div>
          </nav>
        </>
      ) : null}

      <Sheet side={side} open={more} onOpenChange={setMore}>
      <SheetContent>
        <SheetTitle className="px-5 pt-5 type-h4 font-semibold">More</SheetTitle>
        <div className="flex flex-col gap-4 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <Section title="Meals">
            <div className={cn("grid gap-2", renew ? "grid-cols-3" : "grid-cols-2")}>
              <Tile to="/app/menu" Icon={UtensilsCrossed} tint="orange" label="Weekly menu" sublabel="This week" onClick={() => setMore(false)} />
              {renew ? <Tile href={site(`/plan?${renew}`)} Icon={RefreshCw} tint="green" label="Renew" sublabel="Same plan" primary /> : null}
              <Tile href={site("/plan")} Icon={Plus} tint="blue" label="New order" sublabel="Another plan" />
            </div>
          </Section>
          <Section title="Money">
            <Row to="/app/finances" Icon={Coins} tint="amber" label="Finances" sublabel="Coins, bills and payments" onClick={() => setMore(false)} />
          </Section>
          <Section title="Appearance">
            <ThemeSwitch />
          </Section>
        </div>
      </SheetContent>
      </Sheet>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="type-overline font-semibold text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Tile({ to, href, Icon, tint, label, sublabel, primary, onClick }: { to?: "/app/menu"; href?: string; Icon: LucideIcon; tint: Tint; label: string; sublabel: string; primary?: boolean; onClick?: () => void }) {
  const className = cn(FOCUS, "flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-2xl border border-border bg-card p-3 text-center transition-transform active:scale-[.97] motion-reduce:transition-none", primary && "border-brand bg-tint");
  const body = (
    <>
      <IconTile Icon={Icon} tint={tint} />
      <span className="type-body-s font-semibold leading-tight">{label}</span>
      <span className="type-caption leading-tight text-muted-foreground">{sublabel}</span>
    </>
  );
  return to ? (
    <Link to={to} className={className} onClick={onClick}>
      {body}
    </Link>
  ) : (
    <a href={href} className={className}>
      {body}
    </a>
  );
}

function Row({ to, href, Icon, tint, label, sublabel, onClick }: { to?: "/app/menu" | "/app/finances"; href?: string; Icon: LucideIcon; tint: Tint; label: string; sublabel: string; onClick?: () => void }) {
  const className = cn(FOCUS, "flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-card px-3 transition-transform active:scale-[.98]");
  const body = (
    <>
      <IconTile Icon={Icon} tint={tint} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body font-semibold">{label}</span>
        <span className="type-caption text-muted-foreground">{sublabel}</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
  return to ? (
    <Link to={to} className={className} onClick={onClick}>
      {body}
    </Link>
  ) : (
    <a href={href} className={className}>
      {body}
    </a>
  );
}

export function ThemeSwitch() {
  const [pref, setPref] = useState<ThemePref>("light");
  useEffect(() => {
    try {
      const stored = localStorage.getItem(APP_THEME_KEY);
      if (isThemePref(stored)) setPref(stored);
    } catch {}
  }, []);
  useEffect(() => {
    if (pref !== "system") return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyAppTheme("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [pref]);

  function choose(next: ThemePref) {
    setPref(next);
    try {
      localStorage.setItem(APP_THEME_KEY, next);
    } catch {}
    applyAppTheme(next);
  }

  return (
    <div role="group" aria-label="Theme" className="flex gap-1 rounded-full bg-muted p-1">
      {THEMES.map(({ id, label, Icon }) => (
        <button key={id} type="button" aria-pressed={pref === id} onClick={() => choose(id)} className={cn(FOCUS, "flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full type-body-s font-semibold text-muted-foreground transition-colors aria-pressed:bg-card aria-pressed:text-brand")}>
          <Icon aria-hidden className="size-4" />
          {label}
        </button>
      ))}
    </div>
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
      forgetShell();
      // Cached pages belong to the person who just left.
      router.clearCache();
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
