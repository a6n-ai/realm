import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import { Bell, CalendarDays, ChevronLeft, ChevronRight, LifeBuoy, type LucideIcon, MapPin, Phone, ShieldCheck, SunMoon, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { formatDay, fromIso } from "../../../lib/plan-builder";
import type { Marketing } from "../../../lib/subscribe/account/marketing";
import type { SavedAddress } from "../../../lib/subscribe/account/service";
import type { Me } from "../../../lib/subscribe/me.fns";
import { CARD } from "../../home/parts";
import { SignOutButton, ThemeSwitch } from "../customer-shell";
import { IconTile, type Tint } from "../icon-tile";
import { AddressBook } from "./address-book";
import { Notifications } from "./notifications";
import { PhoneForm } from "./phone-form";
import { ProfileForm } from "./profile-form";
import { Security } from "./security";

export const SECTIONS = ["profile", "security", "phone", "addresses", "notifications", "appearance", "orders"] as const;
export type Section = (typeof SECTIONS)[number];

const TITLE: Record<Section, string> = {
  profile: "Profile",
  security: "Security",
  phone: "Phone",
  addresses: "Delivery address",
  notifications: "Notifications",
  appearance: "Appearance",
  orders: "Orders",
};
const ROW = "flex min-h-14 items-center gap-3 px-4 py-3 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-muted";

function RowBody({ Icon, tint, label, hint }: { Icon: LucideIcon; tint: Tint; label: string; hint: string }) {
  return (
    <>
      <IconTile Icon={Icon} tint={tint} />
      <span className="min-w-0 flex-1">
        <span className="block type-body font-semibold">{label}</span>
        <span className="block type-caption text-muted-foreground">{hint}</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="px-4 type-caption font-semibold uppercase tracking-wider text-muted-foreground">{label}</h2>
      <div className={cn(CARD, "divide-y divide-border overflow-hidden")}>{children}</div>
    </div>
  );
}

type Props = { me: Extract<Me, { state: "ok" }>; addresses: SavedAddress[]; marketing: Marketing | null; passwordSet: boolean; section?: Section };

/** A list of sections on a phone, list and section side by side on a desktop. */
export function AccountView({ me, addresses, marketing, passwordSet, section }: Props) {
  const shown = !section || (section === "notifications" && !marketing) ? "profile" : section;
  const name = me.profile.name || "Your account";
  const initials = (me.profile.name || me.email)
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join("");
  const row = (to: Section, Icon: LucideIcon, tint: Tint, hint: string) => (
    <Link to="/app/account" search={{ section: to }} aria-current={shown === to ? "page" : undefined} className={cn(ROW, "lg:aria-[current=page]:bg-tint")}>
      <RowBody Icon={Icon} tint={tint} label={TITLE[to]} hint={hint} />
    </Link>
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className={cn(section && "max-lg:hidden")}>
        <p className="type-caption font-semibold uppercase tracking-[0.2em] text-brand">Account</p>
        <h1 className="type-h2 font-bold">
          Your <em className="text-brand">account</em>
        </h1>
      </header>
      <div className="grid gap-6 lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Account sections" className={cn("flex flex-col gap-5", section && "max-lg:hidden")}>
          <Link to="/app/account" search={{ section: "profile" }} aria-current={shown === "profile" ? "page" : undefined} className={cn(CARD, ROW, "py-4 lg:aria-[current=page]:bg-tint")}>
            <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-brand type-h4 font-semibold uppercase text-brand-foreground">
              {initials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate type-body font-semibold">{name}</span>
              <span className="block truncate type-caption text-muted-foreground">{me.email}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
          <Group label="Account">
            {row("security", ShieldCheck, "green", "Email, password, devices")}
            {row("phone", Phone, "blue", "How we reach you")}
          </Group>
          <Group label="Preferences">
            {row("addresses", MapPin, "orange", "Where your meals go")}
            {marketing ? row("notifications", Bell, "amber", "Offers and news by email") : null}
            {row("appearance", SunMoon, "gray", "Light, auto or dark")}
          </Group>
          <Group label="Money">
            <Link to="/app/finances" search={{}} className={ROW}>
              <RowBody Icon={Wallet} tint="green" label="Finances" hint="Coins, bills and payments" />
            </Link>
            {row("orders", CalendarDays, "blue", "Your plans")}
          </Group>
          <Group label="Help">
            <Link to="/app/support" search={{ order: undefined }} className={ROW}>
              <RowBody Icon={LifeBuoy} tint="plum" label="Need help? Support" hint="Ask us anything" />
            </Link>
          </Group>
          <div className={cn(CARD, "flex flex-col items-center overflow-hidden [&_button]:min-h-14 [&_button]:w-full [&_button]:self-stretch [&_button]:border-0 [&_button]:bg-transparent [&_button]:font-semibold [&_button]:text-destructive")}>
            <SignOutButton />
          </div>
        </nav>

        <section aria-label={TITLE[shown]} className={cn("flex min-w-0 max-w-2xl flex-col gap-4", !section && "max-lg:hidden")}>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center lg:block">
            {section ? (
              <Link to="/app/account" search={{}} className="inline-flex min-h-11 items-center gap-0.5 justify-self-start type-body-s font-semibold text-brand lg:hidden">
                <ChevronLeft aria-hidden className="size-5" />
                Account
              </Link>
            ) : null}
            <h2 className="col-start-2 type-h4 font-semibold">{TITLE[shown]}</h2>
          </div>
          {shown === "profile" ? <ProfileForm email={me.email} profile={me.profile} /> : null}
          {shown === "security" ? <Security email={me.email} passwordSet={passwordSet} /> : null}
          {shown === "phone" ? <PhoneForm phone={me.profile.phone ?? null} /> : null}
          {shown === "addresses" ? <AddressBook addresses={addresses} /> : null}
          {shown === "notifications" && marketing ? <Notifications marketing={marketing} /> : null}
          {shown === "appearance" ? (
            <div className={cn(CARD, "p-5 sm:p-8")}>
              <ThemeSwitch />
            </div>
          ) : null}
          {shown === "orders" ? <Orders plans={me.plans} /> : null}
        </section>
      </div>
    </div>
  );
}

function Orders({ plans }: { plans: Extract<Me, { state: "ok" }>["plans"] }) {
  if (!plans.length) return <p className={cn(CARD, "p-5 type-body text-muted-foreground")}>You have no plan yet.</p>;
  return (
    <ul className={cn(CARD, "divide-y divide-border overflow-hidden")}>
      {plans.map((p) => (
        <li key={p.id}>
          <Link to="/app/deliveries/$orderId" params={{ orderId: p.id }} className={ROW}>
            <span className="min-w-0 flex-1">
              <span className="block type-body font-semibold">{p.planName}</span>
              <span className="block type-caption text-muted-foreground">From {formatDay(fromIso(p.startDate))}</span>
            </span>
            <span className="shrink-0 rounded-full bg-muted px-3 py-1 type-caption font-semibold capitalize text-muted-foreground">{p.status === "pending" ? "Awaiting approval" : p.status}</span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
