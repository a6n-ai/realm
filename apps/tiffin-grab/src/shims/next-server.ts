// Replaces `next/server` in the TanStack build (alias in vite.config.mts; deleted in the final phase). Shared code uses
// only after(); route handlers (NextResponse, NextRequest) arrive with the API phase.
import { waitUntil } from "cloudflare:workers";

/** Next's after(): run once the response is on its way, keeping the Worker alive until it is done. */
export function after(task: (() => unknown) | Promise<unknown>): void {
  waitUntil(
    Promise.resolve()
      .then(() => (typeof task === "function" ? task() : task))
      .then(() => undefined)
      .catch((error) => console.error("[after] task failed", error)),
  );
}
