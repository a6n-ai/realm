import { MODE_COOKIE, parseMode } from "@/lib/mode/cookie";
import { resolveMode } from "@/lib/mode/resolve";
import { getAppSettings } from "@/lib/settings";

type Request = { host: string | null; cookies: Parameters<typeof resolveMode>[1]; route: string; mode?: string };

/** What the subscribe and checkout layout needs. `mode` is a ?mode= the cookie may not hold yet. */
export async function funnelShellData({ host, cookies, route, mode }: Request) {
  const { currency, timezone } = await getAppSettings();
  const asked = parseMode(mode);
  const jar: Request["cookies"] = asked ? { get: (name) => (name === MODE_COOKIE ? { value: asked } : cookies.get(name)) } : cookies;
  return { currency, timezone, mode: resolveMode(host, jar, null, route) };
}
