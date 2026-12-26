import { getShell } from "../../lib/auth/shell.fns";
import { createStaffContext } from "../../lib/auth/staff-context";
import { staffRulesFn } from "../../lib/settings/settings.fns";

type Shell = Awaited<ReturnType<typeof getShell>>;
// Anyone else is redirected by the layout and has no rules to read.
const isStaff = (shell: Shell) => Boolean(shell?.organization && shell.user.passwordSet);

// One after the other: during a page render a refused server function sets the status of the page itself,
// which would turn the redirect to sign-in into a 401.
const loadOnServer = async () => {
  const shell = await getShell();
  return { shell, rules: isStaff(shell) ? await staffRulesFn() : null };
};

// Side by side: in the browser each call has its own response.
const loadInBrowser = async () => {
  const rules = staffRulesFn();
  rules.catch(() => {});
  const shell = await getShell();
  return { shell, rules: isStaff(shell) ? await rules : null };
};

// Kept in the browser only: on the server one module serves every visitor.
const browser = typeof window === "undefined" ? null : createStaffContext(loadInBrowser);

export const staffContext = (path: string, preload: boolean) => (browser ? browser.get(path, preload) : loadOnServer());
export const staffNavigating = (change: { pathChanged: boolean; hrefChanged: boolean }) => browser?.navigating(change);
export const forgetStaffContext = () => browser?.forget();
