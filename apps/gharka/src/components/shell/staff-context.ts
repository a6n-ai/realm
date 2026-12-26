import { createSessionCache } from "@foundry/navigation/session-cache";
import { getShell } from "../../lib/auth/shell.fns";
import { staffRulesFn } from "../../lib/settings/settings.fns";

type Shell = NonNullable<Awaited<ReturnType<typeof getShell>>>;
type StaffContext = { shell: Shell; rules: Awaited<ReturnType<typeof staffRulesFn>> | null };
// Anyone else is redirected by the layout and has no rules to read.
const isStaff = (shell: Shell | null) => Boolean(shell?.organization && shell.user.passwordSet);

// One after the other: during a page render a refused server function sets the status of the page itself,
// which would turn the redirect to sign-in into a 401.
const loadOnServer = async (): Promise<StaffContext | null> => {
  const shell = await getShell();
  return shell && { shell, rules: isStaff(shell) ? await staffRulesFn() : null };
};

// Side by side: in the browser each call has its own response.
const loadInBrowser = async (): Promise<StaffContext | null> => {
  const rules = staffRulesFn();
  rules.catch(() => {});
  const shell = await getShell();
  return shell && { shell, rules: isStaff(shell) ? await rules : null };
};

// Set by the staff layout; a background check that finds a changed or ended session reloads the layout's guard.
let reload = () => {};
export const onStaffChange = (fn: () => void) => {
  reload = fn;
};

// This only decides what the shell draws: every server function still checks its own actor.
export const staffCache = createSessionCache<StaffContext>({
  load: typeof window === "undefined" ? loadOnServer : loadInBrowser,
  onChange: () => reload(),
  complete: ({ shell }) => isStaff(shell),
});
