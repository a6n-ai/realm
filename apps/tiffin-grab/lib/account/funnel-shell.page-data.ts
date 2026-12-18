import { getAppSettings } from "@/lib/wire/settings.d1";
import { shapeFunnelShell, type FunnelRequest } from "./funnel-shell.shape";

/** What the subscribe and checkout layout needs. */
export async function funnelShellData(req: FunnelRequest) {
  return shapeFunnelShell(await getAppSettings(), req);
}
