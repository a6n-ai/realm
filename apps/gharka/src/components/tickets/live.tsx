import { useChannel } from "@foundry/realtime/client";
import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { createCoalescer } from "./coalesce";

// Shared by every mounted hook: the page and the shell each listen, and one reply pings both.
const refresh = createCoalescer(300);
let mounted = 0;

/** Reloads the route's data when the channel says a ticket changed. The ping carries no content. */
export function useRefreshOn(channel: string | null): void {
  const router = useRouter();
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
      if (!mounted) refresh.cancel();
    };
  }, []);
  useChannel(channel, (e) => {
    if (e.type === "message") refresh.schedule(() => void router.invalidate());
  }, { catchUp: true });
}

/** `useTyping` only stops on idle; this ends the peer's "typing..." at once. */
export function stopTyping(channel: string): void {
  void fetch("/api/realtime/typing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channel, typing: false }), keepalive: true });
}
