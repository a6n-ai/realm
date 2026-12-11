import { createFileRoute } from "@tanstack/react-router";
import { AlarmClockIcon, CalendarOffIcon, PuzzleIcon, UserIcon, UsersIcon, WebhookIcon } from "lucide-react";
import { SettingsDirectory as Directory, type DirectoryGroup } from "@foundry/console/settings-directory";

export const Route = createFileRoute("/app/staff/settings/")({ component: SettingsDirectory });

function SettingsDirectory() {
  const { shell } = Route.useRouteContext();
  const can = (p: (typeof shell.permissions)[number]) => shell.permissions.includes(p);
  const groups: DirectoryGroup[] = [
    {
      title: "Business",
      items: [
        { label: "Cutoff", description: "When orders lock, and temporary changes to it", to: "/app/staff/kitchen/catalog/delivery", icon: AlarmClockIcon, tone: "orange", hidden: !can("settings:read") },
        { label: "Holidays", description: "Days the kitchen is closed", to: "/app/staff/kitchen/catalog/delivery", icon: CalendarOffIcon, tone: "red", hidden: !can("settings:read") },
        { label: "Owner assignment", description: "Who owns new inquiries and orders", to: "/app/staff/settings/owner-assignment", icon: UsersIcon, tone: "blue", hidden: !can("settings:read") },
      ],
    },
    {
      title: "Integrations",
      items: [{ label: "Integrations", description: "Connect payments", to: "/app/staff/settings/integrations", icon: PuzzleIcon, tone: "indigo", hidden: !can("payment:settings") }],
    },
    {
      title: "Growth",
      items: [{ label: "Lead sources", description: "Where inquiries come from", to: "/app/staff/settings/lead-sources", icon: WebhookIcon, tone: "teal", hidden: !can("settings:read") }],
    },
    {
      title: "You",
      items: [{ label: "Account", description: "Your name, password and sessions", to: "/app/staff/settings/account", icon: UserIcon, tone: "green" }],
    },
  ];
  return <Directory groups={groups} search="Search settings" />;
}
