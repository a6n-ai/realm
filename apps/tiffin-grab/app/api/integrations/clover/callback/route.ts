import {
  exchangeCloverAuthorizationCode,
  loadCloverAppCredentialsFromEnv,
  parseCloverOAuthCallback,
  consumeCloverOAuthState,
  persistCloverOAuthConnection,
} from "@foundry/clover";
import { can } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { cookies } from "@/lib/web/headers";
import { integrationsConfigStore } from "@/lib/payments/integrations-config";

// A plain Response: the TanStack build serves this handler too, and has no NextResponse.
const redirectTo = (url: URL) => new Response(null, { status: 307, headers: { location: url.toString() } });

function settingsRedirect(request: Request, query: Record<string, string>) {
  const url = new URL("/dashboard/settings/clover", request.url);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return redirectTo(url);
}

/** Clover OAuth callback. Secrets never leave the server; the admin UI sees only a public projection. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session?.user || !(await can({ settings: ["write"] }))) {
    return redirectTo(new URL("/login", request.url));
  }

  const { searchParams } = new URL(request.url);
  const cb = parseCloverOAuthCallback(searchParams);

  if (cb.error) {
    return settingsRedirect(request, { clover: "error", reason: cb.error });
  }
  if (!(await consumeCloverOAuthState(await cookies(), cb.state))) {
    return settingsRedirect(request, { clover: "error", reason: "invalid_state" });
  }
  if (!cb.code || !cb.merchantId) {
    return settingsRedirect(request, { clover: "error", reason: "missing_code" });
  }

  const credentials = loadCloverAppCredentialsFromEnv();
  if (!credentials) {
    return settingsRedirect(request, { clover: "error", reason: "missing_credentials" });
  }

  try {
    const tokens = await exchangeCloverAuthorizationCode({
      credentials,
      code: cb.code,
    });
    await persistCloverOAuthConnection(integrationsConfigStore, {
      credentials,
      merchantId: cb.merchantId,
      tokens,
    });
    return settingsRedirect(request, { clover: "connected" });
  } catch (err) {
    const reason = err instanceof Error ? err.message.slice(0, 120) : "token_exchange_failed";
    return settingsRedirect(request, { clover: "error", reason });
  }
}
