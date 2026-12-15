import type { SendState } from "@/lib/notifications/send-state";

export type DeliveryState = {
  key: string;
  status: string;
  sentAt: number | null;
  deliveredAt: number | null;
  bouncedAt: number | null;
  complainedAt: number | null;
  opens: number;
  error: string | null;
};

export const likePrefix = (prefix: string) => `${prefix.replace(/[\\%_]/g, "\\$&")}%`;

/** Relay's view of a relay_outbox row: Relay wins over the local row when Relay has one; a "skipped" reads as the engine's "sent". */
export function engineStatus(status: string): string {
  return status === "skipped" ? "sent" : status;
}

export function relaySendState(last: (SendState & { key?: string }) | null, state: Map<string, DeliveryState>): SendState | null {
  if (!last) return null;
  const { key, ...base } = last;
  const s = key ? state.get(key) : undefined;
  if (!s) return { ...base, status: engineStatus(base.status) };
  return { status: engineStatus(s.status), at: base.at, deliveredAt: s.deliveredAt, openedAt: s.opens > 0 ? s.sentAt : null };
}
