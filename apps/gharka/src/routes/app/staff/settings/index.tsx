import { createFileRoute } from "@tanstack/react-router";
import { AlarmClockIcon, CalendarOffIcon, CalendarRangeIcon, ChefHatIcon, GlobeIcon, LifeBuoyIcon, MegaphoneIcon, PuzzleIcon, RulerIcon, UploadIcon, UserIcon, UsersIcon, WebhookIcon } from "lucide-react";
import { SettingsDirectory as Directory, type DirectoryGroup } from "@foundry/ui/admin/settings-directory";

export const Route = createFileRoute("/app/staff/settings/")({ component: SettingsDirectory });

function SettingsDirectory() {
  const { shell } = Route.useRouteContext();
  const can = (p: (typeof shell.permissions)[number]) => shell.permissions.includes(p);
  const groups: DirectoryGroup[] = [
    {
      title: "Business",
      items: [
        { label: "General", description: "Timezone and currency", to: "/app/staff/settings/general", icon: GlobeIcon, tone: "blue", hidden: !can("settings:read") },
        { label: "Cutoff", description: "When orders lock, and temporary changes to it", to: "/app/staff/settings/cutoff", icon: AlarmClockIcon, tone: "orange", hidden: !can("settings:read") },
        { label: "Holidays", description: "Days the kitchen is closed", to: "/app/staff/settings/holidays", icon: CalendarOffIcon, tone: "red", hidden: !can("settings:read") },
        { label: "Order periods", description: "The lengths and delivery days you sell", to: "/app/staff/settings/order-periods", icon: CalendarRangeIcon, tone: "sky", hidden: !can("settings:read") },
        { label: "Kitchen", description: "Daily fixed costs and the menu cycle", to: "/app/staff/settings/kitchen", icon: ChefHatIcon, tone: "green", hidden: !can("kitchen:read") },
        { label: "Portion sizes", description: "The sizes plans can offer", to: "/app/staff/settings/portion-sizes", icon: RulerIcon, tone: "green", hidden: !can("kitchen:read") },
        { label: "Owner assignment", description: "Who owns new inquiries and orders", to: "/app/staff/settings/owner-assignment", icon: UsersIcon, tone: "blue", hidden: !can("settings:read") },
      ],
    },
    {
      title: "Integrations",
      items: [{ label: "Integrations", description: "Connect payments", to: "/app/staff/settings/integrations", icon: PuzzleIcon, tone: "indigo", hidden: !can("payment:settings") }],
    },
    {
      title: "Setup",
      // organization:delete is the owner-only permission; the server checks the role again.
      items: [{ label: "Import workbook", description: "Replace the kitchen with the workbook", to: "/app/staff/settings/import", icon: UploadIcon, tone: "gray", hidden: !can("organization:delete") }],
    },
    {
      title: "Growth",
      items: [
        { label: "Promotions", description: "Home page sticker, popup and offers", to: "/app/staff/settings/promotions", icon: MegaphoneIcon, tone: "pink", hidden: !can("settings:read") },
        { label: "Lead sources", description: "Where inquiries come from", to: "/app/staff/settings/lead-sources", icon: WebhookIcon, tone: "teal", hidden: !can("settings:read") },
      ],
    },
    {
      title: "Support",
      items: [{ label: "Support", description: "Ticket categories and sub-categories", to: "/app/staff/settings/support", icon: LifeBuoyIcon, tone: "orange", hidden: !can("settings:read") }],
    },
    {
      title: "You",
      items: [{ label: "Account", description: "Your name, password and sessions", to: "/app/staff/settings/account", icon: UserIcon, tone: "green" }],
    },
  ];
  return <Directory groups={groups} search="Search settings" />;
}
