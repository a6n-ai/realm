import type { ReactNode } from "react";
import { requirePagePermission } from "@/lib/auth/guards";
import { organizationFrame } from "@/lib/services/organization.page-data";
import { OrganizationFrame } from "./organization-frame";

export default async function OrganizationLayout({ children }: { children: ReactNode }) {
  await requirePagePermission({ member: ["update"] });
  return <OrganizationFrame {...await organizationFrame()}>{children}</OrganizationFrame>;
}
