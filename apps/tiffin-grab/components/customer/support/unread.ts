"use client";
import { useEffect, useState } from "react";
import { localStore } from "@foundry/ui/safe-storage";

// Per-device read state.
// ponytail: localStorage, so "seen" does not follow the customer across devices; a server-side marker needs a section_seen value.
const KEY = "tg.support.seen";
const EVENT = "tg-support-seen";

function readSeen(): Record<string, number> {
  return localStore.getJson<Record<string, number>>(KEY, {});
}

export function unreadCount(replies: Record<string, number>, seen: Record<string, number>): number {
  return Object.entries(replies).filter(([id, at]) => at > (seen[id] ?? 0)).length;
}

export function useSupportUnread(replies: Record<string, number>): number {
  const [seen, setSeen] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    const sync = () => setSeen(readSeen());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => (window.removeEventListener(EVENT, sync), window.removeEventListener("storage", sync));
  }, []);
  // Nothing before the browser read, rather than a false badge.
  return seen ? unreadCount(replies, seen) : 0;
}

export function useMarkTicketSeen(ticketId: string, latestAt: number) {
  useEffect(() => {
    const seen = readSeen();
    if ((seen[ticketId] ?? 0) >= latestAt) return;
    seen[ticketId] = Math.max(latestAt, Date.now());
    localStore.setJson(KEY, seen);
    window.dispatchEvent(new Event(EVENT));
  }, [ticketId, latestAt]);
}
