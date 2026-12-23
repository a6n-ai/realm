import type { Shell } from "./shell";

// Internal route paths only ("/" is the public home). Browsers strip tabs and newlines, so no whitespace.
const SAFE_PATH = /^\/app(?![^/?#])[^\\\s\x00-\x1f\x7f]*$/;

export function safeRedirect(path: unknown): string {
  // An encoded slash or backslash could be decoded into "//host" by a router downstream.
  if (typeof path !== "string" || !SAFE_PATH.test(path) || /%(2f|5c)/i.test(path)) return "/app";
  // Dot segments ("/app/../x", "%2e%2e") would climb out of the app.
  return /^\/app(\/|$)/.test(new URL(path, "http://x").pathname) ? path : "/app";
}

// Everyone who signs in here is staff; someone with no organisation lands on a page that says so.
export const landingFor = (shell: Shell): "/app/staff" | "/app/no-access" => (shell.organization ? "/app/staff" : "/app/no-access");
