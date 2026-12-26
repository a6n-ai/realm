/**
 * The staff layout asks the server who is signed in before every navigation, and the page's own data waits for that.
 * Switching a tab, filter or page number stays on the same path, so there the last answer is used again for a minute.
 * This only decides what the shell draws: every server function still checks its own actor.
 */
const KEEP_MS = 60_000;

export function createStaffContext<T>(load: () => Promise<T>, now: () => number = Date.now) {
  let kept: { path: string; at: number; value: T } | null = null;
  let searchOnly = false;
  return {
    /** Called before each navigation. A reload of the same URL (router.invalidate) is not one: it must ask again. */
    navigating({ pathChanged, hrefChanged }: { pathChanged: boolean; hrefChanged: boolean }) {
      searchOnly = hrefChanged && !pathChanged;
    },
    async get(path: string, preload: boolean): Promise<T> {
      if (kept && kept.path === path && now() - kept.at < KEEP_MS && (preload || searchOnly)) return kept.value;
      const value = await load();
      if (!preload) kept = { path, at: now(), value };
      return value;
    },
    forget() {
      kept = null;
    },
  };
}
