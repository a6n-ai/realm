import type { NavGroup } from "@foundry/ui/admin/nav";
import { Building2Icon, InboxIcon, type LucideIcon, PackageIcon, SettingsIcon } from "lucide-react";
import type { Permission } from "../lib/auth/permissions";

export type CreateKind = "enquiry" | "invite";
export type CreateItem = { kind: CreateKind; label: string };

// A labelled group with several pages is one sidebar row that opens its own list; this is its icon. None here yet.
export const SECTION_ICONS: Record<string, LucideIcon> = {};

export const NAV: NavGroup[] = [
  {
    items: [
      { label: "Enquiries", to: "/app/staff/enquiries", icon: InboxIcon },
      { label: "Catalogue", to: "/app/staff/catalogue", icon: PackageIcon },
    ],
  },
  {
    items: [
      { label: "Settings", to: "/app/staff/settings", icon: SettingsIcon },
      { label: "Organization", to: "/app/staff/organization", icon: Building2Icon },
    ],
  },
];

export function createItems(permissions: readonly Permission[]): CreateItem[] {
  const items: [Permission, CreateItem][] = [
    ["enquiry:create", { kind: "enquiry", label: "New enquiry" }],
    ["invitation:create", { kind: "invite", label: "Invite member" }],
  ];
  return items.filter(([permission]) => permissions.includes(permission)).map(([, item]) => item);
}
