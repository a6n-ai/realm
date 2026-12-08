import { headers } from "next/headers";
import { acceptInvitationOrSignOut } from "@/lib/auth/accept-invitation";
import { appOrigin } from "@/lib/runtime/env";

// Magic-link landing for a staff invite: the link already signed the invitee
// in, so accept here (a route handler, not the page — accepting can rewrite
// the session cookie, which a server component render can't). Absolute
// redirects built on BETTER_AUTH_URL; request.url is the internal host behind
// the proxy.
export async function GET(_req: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = await params;
  const h = await headers();
  // A plain Response: the TanStack build serves this handler too, and has no NextResponse.
  const to = (path: string) => new Response(null, { status: 307, headers: { location: new URL(path, appOrigin()).toString() } });
  if (!(await acceptInvitationOrSignOut(invitationId, h))) return to(`/accept-invitation/${invitationId}?error=invitation`);
  // No password yet — /set-password finishes setup, then on to /dashboard.
  return to("/set-password");
}
