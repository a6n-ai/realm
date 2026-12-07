import type { usersService } from "@/lib/services/users.service";
import { customerModes } from "@/lib/mode/customer-modes";
import { openModes } from "@/lib/mode/open-modes";
import { isRenewRoute, resolveMode } from "@/lib/mode/resolve";
import { mintRealtimeTokens } from "@/lib/realtime/mint";
import { notifyChannel } from "@/lib/realtime/notify";
import { getAppSettings } from "@/lib/settings";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { ticketsService } from "@/lib/support/tickets.service";
import { displayBalance } from "@/lib/wallet/display-balance";
import { walletService } from "@/lib/wallet/wallet.service";

type User = Awaited<ReturnType<typeof usersService.read>>;
type Request = { host: string | null; cookies: Parameters<typeof resolveMode>[1]; route?: string };

/** What the /me shell shows. Everything is read by the session user's own row. */
export async function customerShellData(user: User, { host, cookies, route = "/me" }: Request) {
  const notify = notifyChannel(user.publicId);
  const [{ timezone, cutoffHour, currency }, coinBalance, staffReplies, realtimeTokens, modes] = await Promise.all([
    getAppSettings(),
    displayBalance(user.id),
    ticketsService.latestStaffReplies(user.id),
    mintRealtimeTokens([notify]),
    customerModes(user.id),
  ]);
  const open = isRenewRoute(route) ? await openModes(await resolveRequestOrg()) : undefined;
  return {
    timezone,
    cutoffHour,
    currency,
    coinBalance,
    coinValue: await walletService.moneyValue(coinBalance, currency),
    userPublicId: user.publicId,
    userName: user.name ?? null,
    userImage: user.image ?? null,
    staffReplies,
    notifyBootstrap: realtimeTokens[notify],
    mode: resolveMode(host, cookies, modes, route, open),
    showModeSwitch: modes.length > 1,
  };
}

export type CustomerShellData = Awaited<ReturnType<typeof customerShellData>>;
