"use client";

import { useState } from "react";
import {
  CalculatorIcon,
  CalendarOffIcon,
  AlarmClockIcon,
  ClockIcon,
  GlobeIcon,
  MailCheckIcon,
  MegaphoneIcon,
  PuzzleIcon,
  ReceiptIcon,
  ScrollTextIcon,
  SearchXIcon,
  SettingsIcon,
  UsersIcon,
  UtensilsCrossedIcon,
  Webhook,
} from "lucide-react";
import type { PluginIcon } from "@foundry/commons/plugin";
import { EmptyState, SearchInput } from "@/components/ds";
import { Button } from "@foundry/ui/button";
import { PLUGIN_METAS, type Tone } from "@/lib/plugins";
import { Skeleton } from "@foundry/ui/skeleton";
import { IconTile } from "./_components/icon-tile";
import { SettingsColumns, SettingsGroup, SettingsGroupSkeleton, SettingsRow } from "./_components/grouped-list";

/** `keywords`: other words the search finds the row by. */
type Item = { label: string; description: string; keywords?: string; icon: PluginIcon; tone: Tone; href: string };
type Group = { title: string; items: Item[] };

const GROUPS: Group[] = [
  {
    title: "Business",
    items: [
      { label: "General", description: "Timezone, currency and pause limits", icon: SettingsIcon, tone: "gray", href: "/dashboard/settings/general" },
      { label: "Cutoff", description: "When orders lock, and temporary changes to it", icon: AlarmClockIcon, tone: "orange", href: "/dashboard/settings/cutoff" },
      { label: "Meal types", description: "Plan types, dish categories, menu setup", icon: UtensilsCrossedIcon, tone: "orange", href: "/dashboard/settings/meal-types" },
      { label: "Costing", description: "Driver and overhead costs, recommended margins for staff", icon: CalculatorIcon, tone: "green", href: "/dashboard/settings/costing" },
      { label: "Taxes", description: "Sales tax by delivery province", icon: ReceiptIcon, tone: "sky", href: "/dashboard/settings/payments/checkout-rules" },
      { label: "Holidays", description: "Kitchen closures and where those deliveries go", icon: CalendarOffIcon, tone: "red", href: "/dashboard/settings/holidays" },
      { label: "Owner assignment", description: "Who owns new inquiries, orders and tickets", icon: UsersIcon, tone: "blue", href: "/dashboard/settings/owner-assignment" },
    ],
  },
  {
    // Every plugin, Google and Meta included, is opened from the marketplace. A plugin gets no row of its own here.
    title: "Integrations",
    items: [
      {
        label: "Plugin marketplace",
        description: "Browse, install and remove plugins",
        keywords: PLUGIN_METAS.map((m) => m.label).join(" "),
        icon: PuzzleIcon,
        tone: "indigo",
        href: "/dashboard/settings/integrations",
      },
    ],
  },
  {
    title: "Growth",
    items: [
      { label: "Promotions", description: "Home page sticker, popup and offers", icon: MegaphoneIcon, tone: "pink", href: "/dashboard/settings/promotions" },
      { label: "Lead sources", description: "Where inquiries come from", icon: Webhook, tone: "teal", href: "/dashboard/settings/lead-sources" },
      { label: "Public website", description: "FAQ and other public content", icon: GlobeIcon, tone: "sky", href: "/dashboard/settings/public-website" },
    ],
  },
  {
    title: "System",
    items: [
      { label: "Scheduled jobs", description: "Automatic jobs, last result and next run", icon: ClockIcon, tone: "gray", href: "/dashboard/settings/scheduled-jobs" },
      { label: "Email tracking", description: "Opens, clicks and delivery records for emails", icon: MailCheckIcon, tone: "blue", href: "/dashboard/settings/email-tracking" },
      { label: "Logs", description: "Customer and staff activity", icon: ScrollTextIcon, tone: "gray", href: "/dashboard/settings/logs" },
    ],
  },
];

export function SettingsDirectory() {
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const visible = q
    ? GROUPS
        .map((g) => ({ ...g, items: g.items.filter((i) => `${i.label} ${i.description} ${i.keywords ?? ""}`.toLowerCase().includes(q)) }))
        .filter((g) => g.items.length)
    : GROUPS;

  return (
    <div className="flex flex-col gap-6">
      <div className="max-w-sm">
        <SearchInput value={query} onChange={setQuery} placeholder="Search settings" />
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={SearchXIcon}
          message={`No setting matches "${query.trim()}".`}
          action={
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear search
            </Button>
          }
        />
      ) : (
        <SettingsColumns>
          {visible.map((g) => (
            <SettingsGroup key={g.title} title={g.title}>
              {g.items.map((i) => (
                <SettingsRow
                  key={i.href}
                  href={i.href}
                  tile={<IconTile icon={i.icon} tone={i.tone} />}
                  label={i.label}
                  description={i.description}
                />
              ))}
            </SettingsGroup>
          ))}
        </SettingsColumns>
      )}
    </div>
  );
}

export function SettingsDirectorySkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-9 max-w-sm" />
      <SettingsColumns>
        {GROUPS.map((g) => (
          <SettingsGroupSkeleton key={g.title} rows={g.items.length} />
        ))}
      </SettingsColumns>
    </div>
  );
}
