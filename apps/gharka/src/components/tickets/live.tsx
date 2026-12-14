import { useChannel } from "@foundry/realtime/client";
import { useRouter } from "@tanstack/react-router";

/** Reloads the route's data when the channel says a ticket changed. The ping carries no content. */
export function useRefreshOn(channel: string | null): void {
  const router = useRouter();
  useChannel(channel, (e) => {
    if (e.type === "message") void router.invalidate();
  }, { catchUp: true });
}

/** `useTyping` only stops on idle; this ends the peer's "typing..." at once. */
export function stopTyping(channel: string): void {
  void fetch("/api/realtime/typing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channel, typing: false }), keepalive: true });
}
