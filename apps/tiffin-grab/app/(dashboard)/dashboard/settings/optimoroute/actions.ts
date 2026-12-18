"use server";
import { staffAction } from "@/lib/actions/staff-action.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { updateOptimoRouteConfig } from "@/lib/optimoroute/config";

export async function saveSendLoad(sendLoad: boolean): Promise<ActionResult> {
  return staffAction({ guard: { settings: ["write"] }, revalidate: ["/dashboard/settings/optimoroute"] }, async () => {
    await updateOptimoRouteConfig({ sendLoad });
  });
}
