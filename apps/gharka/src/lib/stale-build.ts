import { toast } from "@foundry/ui/toast";

// After a deploy, a tab still running the old bundle asks for route chunks whose hashed names are gone.
const STALE_CHUNK = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

export function isStaleBuildError(error: unknown): boolean {
  return STALE_CHUNK.test(String((error as { message?: string })?.message ?? error ?? ""));
}

let prompted = false;

export function promptReload(): void {
  if (prompted) return;
  prompted = true;
  toast("Gharka was updated", {
    description: "Reload to get the latest version.",
    duration: Infinity,
    action: { label: "Reload", onAction: () => window.location.reload() },
  });
}
