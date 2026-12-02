// Replaces `next/headers` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
import { deleteCookie, getRequestHeaders, setCookie } from "@tanstack/react-start/server";

type CookieOptions = Parameters<typeof setCookie>[2];

export async function headers(): Promise<Headers> {
  return new Headers(getRequestHeaders());
}

function parse(header: string | null): [string, string][] {
  const out: [string, string][] = [];
  for (const part of (header ?? "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    let value = part.slice(i + 1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // A client-sent value can be any bytes; keep it raw.
    }
    out.push([part.slice(0, i), value]);
  }
  return out;
}

export async function cookies() {
  const pairs = parse(getRequestHeaders().get("cookie"));
  return {
    get: (name: string) => {
      const hit = pairs.find(([n]) => n === name);
      return hit ? { name: hit[0], value: hit[1] } : undefined;
    },
    getAll: () => pairs.map(([name, value]) => ({ name, value })),
    has: (name: string) => pairs.some(([n]) => n === name),
    set: (name: string, value: string, options?: CookieOptions) => setCookie(name, value, options),
    delete: (name: string) => deleteCookie(name),
  };
}
