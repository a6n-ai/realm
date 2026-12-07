import type { NavGroup } from "@foundry/console/nav";
import { SettingsIcon } from "lucide-react";
import type { Permission } from "../lib/auth/permissions";

export type CreateKind = "invite";
export type CreateItem = { kind: CreateKind; label: string };

export const NAV: NavGroup[] = [{ items: [{ label: "Settings", to: "/app/staff/settings", icon: SettingsIcon }] }];

export function createItems(permissions: readonly Permission[]): CreateItem[] {
  return permissions.includes("invitation:create") ? [{ kind: "invite", label: "Invite member" }] : [];
}
