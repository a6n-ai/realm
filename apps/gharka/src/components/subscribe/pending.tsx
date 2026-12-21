import { cn } from "@foundry/ui/cn";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { CARD, PAGE } from "../home/parts";
import { CustomerShell } from "./customer-shell";
import { Block, shellMemory } from "./loading";
import type { Tab } from "./tabs";

/** A page that is still loading: the remembered bars with the page's frame around the skeleton, or the frame alone when there are none yet. */
export function PendingPage({ tab, children }: { tab: Tab | "menu"; children: ReactNode }) {
  const last = shellMemory();
  return last ? (
    <CustomerShell me={last.me} publicUrl={last.publicUrl} tab={tab}>
      {children}
    </CustomerShell>
  ) : (
    <>{children}</>
  );
}

const LOADING = { "aria-busy": true, "aria-live": "polite" } as const;

export function HomePending() {
  return (
    <PendingPage tab="deliveries">
      <main data-page="app-home" className={`${PAGE} pt-2 pb-16`} {...LOADING}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <Block className="h-9 w-56" />
          <div className={cn(CARD, "flex flex-col gap-4 p-5 sm:p-8")}>
            <Block className="h-6 w-40" />
            <Block className="h-24 w-full" />
            <Block className="h-5 w-3/4" />
          </div>
          <div className={cn(CARD, "p-5 sm:p-8")}>
            <Block className="h-72 w-full" />
          </div>
        </div>
      </main>
    </PendingPage>
  );
}

export function FinancesPending() {
  return (
    <PendingPage tab="account">
      <main data-page="app-finances" className={`${PAGE} pt-2 pb-16`} {...LOADING}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <header>
            <p className="type-caption font-semibold uppercase tracking-[0.2em] text-brand">Account</p>
            <h1 className="type-h2 font-bold">
              Your <em className="text-brand">finances</em>
            </h1>
            <p className="type-body text-muted-foreground">Coins, bills and payments in one place.</p>
          </header>
          <div className={cn(CARD, "grid grid-cols-2 divide-x divide-border")}>
            {[0, 1].map((n) => (
              <div key={n} className="flex flex-col gap-3 p-4 sm:p-5">
                <Block className="h-5 w-20" />
                <Block className="h-8 w-28" />
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            {["Coins", "Bills", "Transactions"].map((label) => (
              <span key={label} className="inline-flex h-11 items-center rounded-full bg-muted px-4 type-body-s font-semibold text-muted-foreground">
                {label}
              </span>
            ))}
          </div>
          <div className={cn(CARD, "flex flex-col gap-3 p-4 sm:p-5")}>
            {[0, 1, 2, 3].map((n) => (
              <Block key={n} className="h-14 w-full" />
            ))}
          </div>
        </div>
      </main>
    </PendingPage>
  );
}

export function SupportPending() {
  return (
    <PendingPage tab="support">
      <main data-page="app-support" className={`${PAGE} pt-2 pb-16`} {...LOADING}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h1 className="type-h2 font-bold">How can we help?</h1>
            <p className="type-body-s text-muted-foreground">Pick a topic or start a new ticket. We reply right here.</p>
          </div>
          <section className="flex flex-col gap-3">
            <h2 className="type-h4 font-semibold">Help with</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <Block key={n} className="h-14 w-full" />
              ))}
            </div>
          </section>
          <div className={cn(CARD, "flex flex-col gap-3 p-4 sm:p-5")}>
            {[0, 1, 2].map((n) => (
              <Block key={n} className="h-16 w-full" />
            ))}
          </div>
        </div>
      </main>
    </PendingPage>
  );
}

export function TicketPending() {
  return (
    <PendingPage tab="support">
      <main data-page="app-ticket" className={`${PAGE} pt-2 pb-16`} {...LOADING}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          <span className="inline-flex min-h-11 items-center gap-1 self-start type-body-s font-semibold text-brand">
            <ChevronLeft aria-hidden className="size-5" />
            Support
          </span>
          <Block className="h-8 w-3/4" />
          <Block className="h-11 w-full" />
          <Block className="h-12 w-full" />
          <div className="flex flex-col gap-3">
            <Block className="h-16 w-3/4 self-start" />
            <Block className="h-12 w-2/3 self-end" />
            <Block className="h-20 w-3/4 self-start" />
          </div>
        </div>
      </main>
    </PendingPage>
  );
}

export function AccountPending() {
  return (
    <PendingPage tab="account">
      <main data-page="app-account" className={`${PAGE} pt-2 pb-16`} {...LOADING}>
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
          <header>
            <p className="type-caption font-semibold uppercase tracking-[0.2em] text-brand">Account</p>
            <h1 className="type-h2 font-bold">
              Your <em className="text-brand">account</em>
            </h1>
          </header>
          <div className="grid gap-6 lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-10">
            <div className="flex flex-col gap-5">
              <Block className="h-20 w-full" />
              {[2, 3, 2].map((rows, g) => (
                <div key={g} className={cn(CARD, "flex flex-col gap-2 p-3")}>
                  {Array.from({ length: rows }, (_, n) => (
                    <Block key={n} className="h-12 w-full" />
                  ))}
                </div>
              ))}
            </div>
            <div className="flex max-w-2xl flex-col gap-4 max-lg:hidden">
              <Block className="h-9 w-48" />
              <Block className="h-64 w-full" />
            </div>
          </div>
        </div>
      </main>
    </PendingPage>
  );
}

export function MenuPending() {
  return (
    <PendingPage tab="menu">
      <main data-page="app-menu" className={`${PAGE} pt-2 pb-16`} {...LOADING}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
          <h1 className="type-h2 font-bold">This week&apos;s menu</h1>
          {[0, 1, 2].map((n) => (
            <div key={n} className={cn(CARD, "flex flex-col gap-3 p-4 sm:p-5")}>
              <Block className="h-6 w-32" />
              <Block className="h-16 w-full" />
              <Block className="h-16 w-full" />
            </div>
          ))}
        </div>
      </main>
    </PendingPage>
  );
}

export function CoinsPending() {
  return (
    <PendingPage tab="refer">
      <main data-page="app-coins" className={`${PAGE} pt-2 pb-16`} {...LOADING}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <h1 className="type-h2 font-bold">My coins</h1>
          <div className={cn(CARD, "flex flex-col gap-3 p-5 sm:p-8")}>
            <Block className="h-6 w-28" />
            <Block className="h-12 w-40" />
          </div>
          <div className={cn(CARD, "flex flex-col gap-3 p-4 sm:p-5")}>
            {[0, 1, 2].map((n) => (
              <Block key={n} className="h-14 w-full" />
            ))}
          </div>
        </div>
      </main>
    </PendingPage>
  );
}
