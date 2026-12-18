import type { ReactNode } from "react";
import { requirePagePermission } from "@/lib/auth/guards.d1";
import { organizationFrame } from "@/lib/wire/organization-pages.d1";
import { OrganizationFrame } from "./organization-frame";

export default async function OrganizationLayout({ children }: { children: ReactNode }) {
  await requirePagePermission({ member: ["update"] });
  return <OrganizationFrame {...await organizationFrame()}>{children}</OrganizationFrame>;
}
