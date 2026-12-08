// TanStack alias for `next/server` (vite.config.mts): shared code only needs after().
import { waitUntil } from "cloudflare:workers";

export function after(task: (() => unknown) | Promise<unknown>): void {
  waitUntil(
    Promise.resolve()
      .then(() => (typeof task === "function" ? task() : task))
      .then(() => undefined)
      .catch((error) => console.error("[after] task failed", error)),
  );
}
