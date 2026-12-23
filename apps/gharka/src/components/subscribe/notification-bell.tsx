import { useChannel } from "@foundry/realtime/client";
import { NotificationBell } from "@relay/ui";
import { useCallback, useRef } from "react";

/** The shared bell, refetching when the server pings this person's `notify:` channel. */
export function CustomerBell({ userId }: { userId: string }) {
  const listeners = useRef(new Set<() => void>());
  useChannel(`notify:${userId}`, (e) => {
    if (e.type === "message") for (const f of listeners.current) f();
  }, { catchUp: true });
  const subscribe = useCallback(async (onEvent: () => void) => {
    listeners.current.add(onEvent);
    return () => void listeners.current.delete(onEvent);
  }, []);
  return <NotificationBell subscribe={subscribe} />;
}
