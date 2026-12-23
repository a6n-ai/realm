import type { Db } from "@/db/d1/client";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { shapeFunnelShell, type FunnelRequest } from "./funnel-shell.shape";

export async function funnelShellDataD1(db: Db, req: FunnelRequest) {
  return shapeFunnelShell(await getAppSettingsD1(db), req);
}
