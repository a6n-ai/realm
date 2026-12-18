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

export async function customerShellData(user: User, { host, cookies, route = "/me" }: Request) {
  const notify = notifyChannel(user.publicId);
  const [{ timezone, cutoffHour, currency, weeklyCutoffs }, coinBalance, staffReplies, realtimeTokens, modes] = await Promise.all([
    getAppSettings(),
    displayBalance(user.id),
    ticketsService.latestStaffReplies(user.id),
    mintRealtimeTokens([notify]),
    customerModes(user.id),
  ]);
  const open = isRenewRoute(route) ? await openModes(await resolveRequestOrg()) : undefined;
  const mode = resolveMode(host, cookies, modes, route, open);
  return {
    timezone,
    cutoffHour,
    // Health closes a whole week on one weekday; the header counts down to that, not to the daily hour.
    weekly: weeklyCutoffs[mode] ?? null,
    currency,
    coinBalance,
    coinValue: await walletService.moneyValue(coinBalance, currency),
    userPublicId: user.publicId,
    userName: user.name ?? null,
    userImage: user.image ?? null,
    staffReplies,
    notifyBootstrap: realtimeTokens[notify],
    mode,
    showModeSwitch: modes.length > 1,
  };
}

export type CustomerShellData = Awaited<ReturnType<typeof customerShellData>>;
