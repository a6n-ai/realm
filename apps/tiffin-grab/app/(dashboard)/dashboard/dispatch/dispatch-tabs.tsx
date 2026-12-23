"use client";

import Link from "@/lib/web/link";
import { usePathname } from "@/lib/web/navigation";
import { TruckIcon, UsersIcon } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@foundry/ui/tabs";

const TABS = [
  { href: "/dashboard/dispatch", label: "Day", icon: TruckIcon },
  { href: "/dashboard/dispatch/drivers", label: "Drivers", icon: UsersIcon },
] as const;

// RoutedTabNav can't be reused here: it doesn't preserve query params across
// tab navigation, and every dispatch tab needs `?date=` carried along.
export function DispatchTabs({ date }: { date: string }) {
  const pathname = usePathname();
  // Exact match: "/dashboard/dispatch" is a prefix of every sibling route.
  const active = TABS.find((t) => pathname === t.href)?.href ?? TABS[0].href;

  return (
    <Tabs value={active} activation="manual">
      <TabsList variant="line" aria-label="Dispatch sections" className="h-auto flex-wrap overflow-x-visible">
        {TABS.map((t) => (
          <TabsTrigger key={t.href} value={t.href} render={<Link href={`${t.href}?date=${date}`} prefetch={false} />}>
            <t.icon /> {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
