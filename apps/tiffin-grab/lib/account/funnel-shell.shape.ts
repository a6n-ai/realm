import { MODE_COOKIE, parseMode } from "@/lib/mode/cookie";
import { resolveMode } from "@/lib/mode/resolve";

export type FunnelRequest = { host: string | null; cookies: Parameters<typeof resolveMode>[1]; route: string; mode?: string };

/** `mode` is a ?mode= the cookie may not hold yet. */
export function shapeFunnelShell(settings: { currency: string; timezone: string }, { host, cookies, route, mode }: FunnelRequest) {
  const asked = parseMode(mode);
  const jar: FunnelRequest["cookies"] = asked ? { get: (name) => (name === MODE_COOKIE ? { value: asked } : cookies.get(name)) } : cookies;
  return { currency: settings.currency, timezone: settings.timezone, mode: resolveMode(host, jar, null, route) };
}
