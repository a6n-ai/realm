import { toast } from "@foundry/ui/toast";

// After a deploy, a tab still running the old bundle asks for route chunks whose hashed names are gone.
const STALE_CHUNK = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

export function isStaleBuildError(error: unknown): boolean {
  return STALE_CHUNK.test(String((error as { message?: string })?.message ?? error ?? ""));
}

const KEY = "gharka-stale-reload";
const WINDOW_MS = 60_000;
type Store = Pick<Storage, "getItem" | "setItem">;

/** True once a reload for a stale build has already been tried in the last minute (or storage cannot remember). */
export function autoReloadSpent(store: Store, now = Date.now()): boolean {
  try {
    const last = Number(store.getItem(KEY));
    return Boolean(last) && now - last < WINDOW_MS;
  } catch {
    return true;
  }
}

/** Takes the one automatic reload; false when it was already used, so a chunk that stays missing never loops. */
export function claimAutoReload(store: Store, now = Date.now()): boolean {
  if (autoReloadSpent(store, now)) return false;
  try {
    store.setItem(KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

let prompted = false;

/** The file the browser failed to fetch, from a message like "Failed to fetch dynamically imported module: https://x/assets/a.js". */
export function failedFile(message: string): string | null {
  return /\/assets\/[^\s"')]+/.exec(message)?.[0] ?? null;
}

export function promptReload(message = ""): void {
  if (prompted) return;
  prompted = true;
  const file = failedFile(message);
  console.error("Gharka: a page file failed to load", message);
  if (claimAutoReload(window.sessionStorage)) {
    window.location.reload();
    return;
  }
  toast("Gharka could not load this page", {
    description: `${file ? `Could not load ${file}. ` : ""}Reload to try again. If it keeps failing, clear this site's data or open it in a private window.`,
    duration: Infinity,
    action: { label: "Reload", onAction: () => window.location.reload() },
  });
}
