import type { NavGroup } from "@foundry/ui/admin/nav";
import {
  BarChart3Icon,
  BellIcon,
  BoxIcon,
  Building2Icon,
  CalendarIcon,
  ChartLineIcon,
  ChefHatIcon,
  CoinsIcon,
  InboxIcon,
  LayoutDashboardIcon,
  LifeBuoyIcon,
  MapIcon,
  type LucideIcon,
  MegaphoneIcon,
  RefreshCwIcon,
  RouteIcon,
  SettingsIcon,
  ShoppingCartIcon,
  TagIcon,
  TruckIcon,
  UsersIcon,
  UtensilsCrossedIcon,
  WalletCardsIcon,
  WalletIcon,
} from "lucide-react";
import type { Permission } from "../lib/auth/permissions";

export type CreateKind = "ticket" | "invite";
export type CreateItem = { kind: CreateKind; label: string };

// A labelled group with several pages is one sidebar row that opens its own list; this is its icon.
export const SECTION_ICONS: Record<string, LucideIcon> = { Dispatch: TruckIcon, Kitchen: ChefHatIcon, Money: WalletIcon, Engage: MegaphoneIcon, Insights: ChartLineIcon };

// Same sections as TiffinGrab's console; Ghar Ka keeps its own data.
export const NAV: NavGroup[] = [
  {
    items: [
      { label: "Overview", to: "/app/staff/overview", icon: LayoutDashboardIcon },
      { label: "Orders", to: "/app/staff/orders", icon: BoxIcon },
      { label: "Unfinished checkouts", to: "/app/staff/unfinished", icon: ShoppingCartIcon },
      { label: "Inquiries", to: "/app/staff/inquiries", icon: InboxIcon },
      { label: "Customers", to: "/app/staff/customers", icon: UsersIcon },
      { label: "Renewals", to: "/app/staff/renewals", icon: RefreshCwIcon },
      { label: "Tickets", to: "/app/staff/tickets", icon: LifeBuoyIcon },
    ],
  },
  {
    label: "Dispatch",
    items: [
      { label: "Routes", to: "/app/staff/dispatch", icon: RouteIcon, exact: true },
      { label: "Delivery map", to: "/app/staff/dispatch/map", icon: MapIcon },
      { label: "Drivers", to: "/app/staff/dispatch/drivers", icon: UsersIcon },
    ],
  },
  {
    label: "Kitchen",
    items: [
      { label: "Daily labels", to: "/app/staff/kitchen/labels", icon: TagIcon },
      { label: "Weekly Menus", to: "/app/staff/kitchen", icon: CalendarIcon, exact: true },
      { label: "Catalog", to: "/app/staff/kitchen/catalog", icon: UtensilsCrossedIcon },
    ],
  },
  {
    label: "Money",
    items: [
      { label: "Payments", to: "/app/staff/payments", icon: WalletCardsIcon },
      { label: "Wallet", to: "/app/staff/wallet", icon: CoinsIcon },
      { label: "Coins", to: "/app/staff/coins", icon: CoinsIcon },
    ],
  },
  {
    label: "Engage",
    items: [
      { label: "Campaigns", to: "/app/staff/campaigns", icon: MegaphoneIcon },
      { label: "Notifications", to: "/app/staff/notifications", icon: BellIcon },
      { label: "Customer groups", to: "/app/staff/customer-groups", icon: UsersIcon },
    ],
  },
  { label: "Insights", items: [{ label: "Analytics", to: "/app/staff/analytics", icon: BarChart3Icon }] },
  {
    items: [
      { label: "Settings", to: "/app/staff/settings", icon: SettingsIcon },
      { label: "Organization", to: "/app/staff/organization", icon: Building2Icon },
    ],
  },
];

export function createItems(permissions: readonly Permission[]): CreateItem[] {
  const items: [Permission, CreateItem][] = [
    ["ticket:create", { kind: "ticket", label: "New ticket" }],
    ["invitation:create", { kind: "invite", label: "Invite member" }],
  ];
  return items.filter(([permission]) => permissions.includes(permission)).map(([, item]) => item);
}
