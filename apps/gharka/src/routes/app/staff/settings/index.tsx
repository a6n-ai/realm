import { createFileRoute } from "@tanstack/react-router";
import { AlarmClockIcon, CalendarOffIcon, PuzzleIcon, SettingsIcon, ShieldIcon, UploadIcon, UserIcon, UsersIcon, UsersRoundIcon, WebhookIcon } from "lucide-react";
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
      // Temporary, owners only (organization:delete): remove with lib/import once production has its catalogue.
      title: "Setup",
      items: [{ label: "Import workbook", description: "Load dishes, recipes and meal sizes once", to: "/app/staff/settings/import", icon: UploadIcon, tone: "gray", hidden: !can("organization:delete") }],
    },
    {
      title: "Growth",
      items: [{ label: "Lead sources", description: "Where inquiries come from", to: "/app/staff/settings/lead-sources", icon: WebhookIcon, tone: "teal", hidden: !can("settings:read") }],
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
      title: "You",
      items: [{ label: "Account", description: "Your name, password and sessions", to: "/app/staff/settings/account", icon: UserIcon, tone: "green" }],
    },
  ];
  return <Directory groups={groups} search="Search settings" />;
}
