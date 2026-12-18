import type { usersService } from "@/lib/services/users.service";
import { customerModes } from "@/lib/mode/customer-modes";
import { openModes } from "@/lib/mode/open-modes";
import { isRenewRoute } from "@/lib/mode/resolve";
import { mintRealtimeTokens } from "@/lib/realtime/mint";
import { notifyChannel } from "@/lib/realtime/notify";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { ticketsService } from "@/lib/support/tickets.service";
import { displayBalance } from "@/lib/wallet/display-balance";
import { walletService } from "@/lib/wallet/wallet.service";
import { shapeCustomerShell, type ShellRequest } from "./customer-shell.shape";

type User = Awaited<ReturnType<typeof usersService.read>>;

export async function customerShellData(user: User, req: ShellRequest) {
  const notify = notifyChannel(user.publicId);
  const [settings, coinBalance, staffReplies, realtimeTokens, modes] = await Promise.all([
    getAppSettings(),
    displayBalance(user.id),
    ticketsService.latestStaffReplies(user.id),
    mintRealtimeTokens([notify]),
    customerModes(user.id),
  ]);
  const open = isRenewRoute(req.route ?? "/me") ? await openModes(await resolveRequestOrg()) : undefined;
  const coinValue = await walletService.moneyValue(coinBalance, settings.currency);
  return shapeCustomerShell({ user, settings, coinBalance, coinValue, staffReplies, notifyBootstrap: realtimeTokens[notify], modes, open }, req);
}

export type CustomerShellData = Awaited<ReturnType<typeof customerShellData>>;
