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
  // Owner writes this (5 to 10 lines). `replies`: ticket id to newest staff reply time.
  // `seen`: ticket id to the newest message time this device has opened.
  // Decide: does a ticket missing from `seen` (new phone, cleared storage) count as unread?
  return 0;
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

export function useMarkTicketSeen(ticketId: string, latestReplyAt: number): void {
  useEffect(() => {
    const seen = readSeen();
    if ((seen[ticketId] ?? 0) >= latestReplyAt) return;
    // Server time only: a fast device clock would hide later replies.
    seen[ticketId] = latestReplyAt;
    localStore.setJson(KEY, seen);
    window.dispatchEvent(new Event(EVENT));
  }, [ticketId, latestReplyAt]);
}
