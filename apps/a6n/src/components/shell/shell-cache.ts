import { createSessionCache } from "@foundry/navigation/session-cache";
import type { Shell } from "../../lib/auth/shell";
import { getShell } from "../../lib/auth/shell.fns";

// Set by the console layout; a background check that finds a changed or ended session reloads the page's guard.
let reload = () => {};
export const onShellChange = (fn: () => void) => {
  reload = fn;
};

// An unfinished account (no password or organisation yet) can change at any moment, so it is asked for again each time.
export const shellCache = createSessionCache<Shell>({ load: () => getShell(), onChange: () => reload(), complete: (shell) => shell.user.passwordSet && !!shell.organization });
