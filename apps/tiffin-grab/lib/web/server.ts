// after(): run a task once the response is sent. Context comes from the provider, so Node (tsx, tests) can import this
// without cloudflare:workers.
import { getCloudflareContext } from "@/lib/runtime/cloudflare-context";

export function after(task: (() => unknown) | Promise<unknown>): void {
  getCloudflareContext().ctx.waitUntil(
    Promise.resolve()
      .then(() => (typeof task === "function" ? task() : task))
      .then(() => undefined)
      .catch((error) => console.error("[after] task failed", error)),
  );
}
