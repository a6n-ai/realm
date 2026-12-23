import { REF_COOKIE } from "@/lib/friends/ref-cookie";
import { getFeed } from "@/lib/notifications/feed";
import { getAppClock } from "@/lib/services/app-settings.service";
import { friendsService } from "@/lib/services/friends.service";
import { walletService } from "@/lib/services/wallet.service";
import { cookies } from "@/lib/web/headers";

/** What the /me header and invite banner draw. The welcome-question redirects are the gate's job, not this loader's. */
export async function customerShellData(userPublicId: string, userId: bigint) {
  const [{ timezone }, jar, wallet, notificationFeed] = await Promise.all([
    getAppClock(),
    cookies(),
    walletService.coinsForFamily(userPublicId).catch(() => null),
    getFeed(userId).catch(() => undefined),
    // Customers are created on several paths (signup, booking, staff); the
    // first /me load is the one place all of them pass, so usernames start here.
    friendsService.ensureUsername(userPublicId).catch((e) => console.error("ensureUsername", e)),
  ]);
  const ref = jar.get(REF_COOKIE)?.value;
  const invite = ref ? await friendsService.previewInvite(userPublicId, ref) : undefined;
  return { timezone, userPublicId, coinBalance: wallet?.balance ?? 0, notificationFeed, invite };
}
