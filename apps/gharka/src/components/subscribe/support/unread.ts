import { localStore } from "@foundry/ui/safe-storage";
import { useEffect, useState } from "react";

// Per-device read state.
const KEY = "gharka.support.seen";
const EVENT = "gharka-support-seen";

function readSeen(): Record<string, number> {
  const raw = localStore.getJson<unknown>(KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, number>) : {};
}

export function unreadCount(replies: Record<string, number>, seen: Record<string, number>): number {
  // A missing ticket counts: a new phone or cleared storage must still surface replies never opened here.
  return Object.entries(replies).filter(([id, at]) => at > (seen[id] ?? 0)).length;
}

export function useSupportUnread(replies: Record<string, number>): number {
  const [seen, setSeen] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    const sync = () => setSeen(readSeen());
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === KEY) sync();
    };
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  // Nothing before the browser read, rather than a false badge.
  return seen ? unreadCount(replies, seen) : 0;
}

/** The seen map with this ticket marked, or null when it already was. Server time only: a fast device clock would hide later replies. */
export function markSeen(seen: Record<string, number>, ticketId: string, latestReplyAt: number): Record<string, number> | null {
  return (seen[ticketId] ?? 0) >= latestReplyAt ? null : { ...seen, [ticketId]: latestReplyAt };
}

export function useMarkTicketSeen(ticketId: string, latestReplyAt: number): void {
  useEffect(() => {
    // A thread left open in a background tab has not been read.
    const mark = () => {
      if (document.visibilityState !== "visible") return;
      const next = markSeen(readSeen(), ticketId, latestReplyAt);
      if (!next) return;
      localStore.setJson(KEY, next);
      window.dispatchEvent(new Event(EVENT));
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [ticketId, latestReplyAt]);
}
