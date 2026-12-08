import { redirect } from "next/navigation";
import { can, requirePagePermission } from "@/lib/auth/guards";
import { TAB_PERMS, firstAllowedTab } from "../tab-perms";

export default async function AnalyticsPage() {
  await requirePagePermission({ analytics: ["read"] });
  redirect(await firstAllowedTab(TAB_PERMS, (perms) => can(perms)));
}
