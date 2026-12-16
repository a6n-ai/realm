// Realtime channel authorization and token minting as the app calls them: same names as `lib/realtime/authorize` and `mint`, with the
// session, the permission check and the ticket-readable check bound to D1.
import { signRealtimeToken, type RealtimeRole } from "@foundry/realtime";
import { realtimeConfigFromEnv } from "@foundry/realtime/server";
import type { RoleValue } from "@foundry/commons";
import { can } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { PAYMENTS_INBOX, TICKETS_INBOX } from "@/lib/realtime/inbox";
import { notifyChannel } from "@/lib/realtime/notify";
import { isStaffRole } from "@/lib/roles";
import { ticketsService } from "./tickets.d1";

export type RealtimeBootstrap = { url: string; token: string };

// Resolve the caller and confirm they may use this channel (notify:<userId>, ticket:<publicId>, tickets:inbox, payments:inbox).
export async function authorizeChannel(channel: string): Promise<{ channel: string; userId: string; role: RealtimeRole } | null> {
  const session = await getSession();
  const userId = session?.user?.id;
  if (!userId) return null;
  const role = session.user.role as RoleValue;
  const realtimeRole: RealtimeRole = isStaffRole(role) ? "staff" : "customer";
  const parts = channel.split(":");
  if (parts.length !== 2) return null;
  const [kind, publicId] = parts;
  if (!kind || !publicId) return null;
  if (kind === "notify") return publicId === userId ? { channel: notifyChannel(userId), userId, role: realtimeRole } : null;
  if (kind === "tickets" && publicId === "inbox") return isStaffRole(role) ? { channel: TICKETS_INBOX, userId, role: "staff" } : null;
  if (kind === "payments" && publicId === "inbox") {
    // Payments nav needs finance:manage: members must not hold the review stream.
    return (await can({ finance: ["manage"] })) ? { channel: PAYMENTS_INBOX, userId, role: "staff" } : null;
  }
  if (kind !== "ticket") return null;
  try {
    await ticketsService.assertReadable(publicId);
  } catch {
    return null;
  }
  // Canonical channel, not the raw request string: callers subscribe and publish on this.
  return { channel: `ticket:${publicId}`, userId, role: realtimeRole };
}

export async function mintRealtimeTokens(channels: string[]): Promise<Record<string, RealtimeBootstrap>> {
  const cfg = realtimeConfigFromEnv();
  if (!cfg) return {};
  const out: Record<string, RealtimeBootstrap> = {};
  for (const channel of channels) {
    const auth = await authorizeChannel(channel);
    if (!auth) continue;
    out[auth.channel] = { url: cfg.url, token: await signRealtimeToken(cfg.secret, { channel: auth.channel, userId: auth.userId, role: auth.role }) };
  }
  return out;
}
