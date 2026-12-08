import type { NavGroup } from "@foundry/console/nav";
import { ChefHatIcon, SettingsIcon } from "lucide-react";
import type { Permission } from "../lib/auth/permissions";

export type CreateKind = "invite";
export type CreateItem = { kind: CreateKind; label: string };

export const NAV: NavGroup[] = [
  {
    items: [
      { label: "Kitchen", to: "/app/staff/kitchen", icon: ChefHatIcon },
      { label: "Settings", to: "/app/staff/settings", icon: SettingsIcon },
    ],
  },
];

export function createItems(permissions: readonly Permission[]): CreateItem[] {
  return permissions.includes("invitation:create") ? [{ kind: "invite", label: "Invite member" }] : [];
}
