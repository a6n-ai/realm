import type { Db } from "@/db/d1/client";
import { customerModesD1 } from "@/lib/mode/customer-modes.d1";
import { openModesD1 } from "@/lib/mode/open-modes.d1";
import { isRenewRoute } from "@/lib/mode/resolve";
import { notifyChannel } from "@/lib/realtime/notify";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { latestStaffReplies } from "@/lib/support/tickets.service.d1";
import { balance, moneyValue } from "@/lib/wallet/wallet.d1";
import { mintRealtimeTokens } from "@/lib/wire/realtime.d1";
import { shapeCustomerShell, type ShellRequest } from "./customer-shell.shape";

/** The signed-in customer's shell. `orgId` is the client the front door resolved, or null. The realtime token is minted for the session user. */
export async function customerShellDataD1(db: Db, user: { id: string; name: string | null; image: string | null }, req: ShellRequest, orgId: string | null) {
  const notify = notifyChannel(user.id);
  const [settings, coinBalance, staffReplies, realtimeTokens, modes] = await Promise.all([
    getAppSettingsD1(db),
    balance(db, user.id),
    latestStaffReplies(db, user.id),
    mintRealtimeTokens([notify]),
    customerModesD1(db, user.id),
  ]);
  const open = isRenewRoute(req.route ?? "/me") ? await openModesD1(db, orgId) : undefined;
  const coinValue = await moneyValue(db, coinBalance, settings.currency);
  return shapeCustomerShell({ user: { publicId: user.id, name: user.name, image: user.image }, settings, coinBalance, coinValue, staffReplies, notifyBootstrap: realtimeTokens[notify], modes, open }, req);
}

export type CustomerShellData = Awaited<ReturnType<typeof customerShellDataD1>>;
