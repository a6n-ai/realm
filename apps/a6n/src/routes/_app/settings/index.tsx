import { type DirectoryGroup, SettingsDirectory } from "@foundry/ui/admin/settings-directory";
import { createFileRoute } from "@tanstack/react-router";
import { UserIcon } from "lucide-react";

export const Route = createFileRoute("/_app/settings/")({ component: SettingsIndex });

const GROUPS: DirectoryGroup[] = [
  { title: "You", items: [{ label: "Account", description: "Change your password", to: "/settings/account", icon: UserIcon, tone: "green" }] },
];

function SettingsIndex() {
  return <SettingsDirectory groups={GROUPS} search="Search settings" />;
}
