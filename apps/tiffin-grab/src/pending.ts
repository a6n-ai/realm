import { navigationDefaults } from "@foundry/navigation/router";

const inDashboard = (path: string | undefined) => path === "/dashboard" || !!path?.startsWith("/dashboard/");

/**
 * How long a navigation may load before its page's skeleton replaces the page on screen. A search-only change keeps the
 * page painted (a skeleton would drop focus and tab state), and so does a move between dashboard pages: the old page
 * stays until the new one's data is in, with the progress bar showing the wait.
 */
export function pendingMsFor(pathChanged: boolean, from: string | undefined, to: string): number {
  return pathChanged && !(inDashboard(from) && inDashboard(to)) ? navigationDefaults.defaultPendingMs : Infinity;
}
