import { createFileRoute } from "@tanstack/react-router";
import { AlarmClockIcon, PuzzleIcon, SettingsIcon, ShieldIcon, SproutIcon, UserCheckIcon, UserIcon, UsersIcon, UsersRoundIcon } from "lucide-react";
import { Directory, type DirectoryGroup } from "../../../../components/page/directory";
import { canManageMembers } from "../../../../lib/auth/permissions";

export const Route = createFileRoute("/app/staff/settings/")({ component: SettingsDirectory });

function SettingsDirectory() {
  const { shell } = Route.useRouteContext();
  const can = (p: (typeof shell.permissions)[number]) => shell.permissions.includes(p);
  const groups: DirectoryGroup[] = [
    {
      title: "Business",
      items: [
        { label: "General", description: "Organisation name", to: "/app/staff/settings/general", icon: SettingsIcon, tone: "gray" },
        { label: "Delivery settings", description: "Delivery days, cutoff and holidays", to: "/app/staff/kitchen/catalog/delivery", icon: AlarmClockIcon, tone: "orange", hidden: !can("settings:read") },
      ],
    },
    {
      title: "Growth",
      items: [
        { label: "Lead sources", description: "Where customers and leads come from", to: "/app/staff/settings/lead-sources", icon: SproutIcon, tone: "green", hidden: !can("settings:read") },
        { label: "Owner assignment", description: "Who new leads and orders go to", to: "/app/staff/settings/owner-assignment", icon: UserCheckIcon, tone: "blue", hidden: !can("settings:read") },
      ],
    },
    {
      title: "Team",
      items: [
        { label: "Members", description: "Who works here, and invites", to: "/app/staff/settings/members", icon: UsersIcon, tone: "blue", hidden: !canManageMembers(shell.permissions) },
        { label: "Roles", description: "What each role may do", to: "/app/staff/settings/roles", icon: ShieldIcon, tone: "indigo", hidden: !can("ac:read") },
        { label: "Teams", description: "Group members, such as drivers or kitchen", to: "/app/staff/settings/teams", icon: UsersRoundIcon, tone: "teal", hidden: !can("team:update") },
      ],
    },
    {
      title: "Integrations",
      items: [{ label: "Integrations", description: "Connect payments", to: "/app/staff/settings/integrations", icon: PuzzleIcon, tone: "pink", hidden: !can("payment:settings") }],
    },
    {
      title: "You",
      items: [{ label: "Account", description: "Your name, password and sessions", to: "/app/staff/settings/account", icon: UserIcon, tone: "green" }],
    },
  ];
  return <Directory groups={groups} search="Search settings" />;
}
