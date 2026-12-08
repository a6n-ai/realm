// The signed-in app and sign-in screens never prompt or load analytics unasked; an earlier yes still applies.
const QUIET = ["/me", "/dashboard", "/login", "/signup", "/forgot-password", "/set-password", "/verify-email", "/magic-link", "/accept-invitation", "/lock", "/no-access"];

// Nothing sits on top of the moment someone is ordering.
const ORDER_FLOW = ["/subscribe", "/checkout", "/me/renew", "/me/trial", "/activate"];
const under = (path: string, p: string) => path === p || path.startsWith(`${p}/`);

export function inOrderFlow(path: string): boolean {
  return ORDER_FLOW.some((p) => under(path, p));
}

export function consentCardOn(path: string): boolean {
  return !QUIET.some((p) => under(path, p)) && !inOrderFlow(path);
}
