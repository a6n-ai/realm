import { headers } from "@/lib/web/headers";
import { acceptInvitationOrSignOut } from "@/lib/auth/accept-invitation.d1";
import { appOrigin } from "@/lib/runtime/env";

// A route handler, not the page: accepting can rewrite the session cookie, which a server component render can't.
// Redirects are built on BETTER_AUTH_URL because request.url is the internal host behind the proxy.
export async function GET(_req: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = await params;
  const h = await headers();
  // A plain Response: the TanStack build serves this handler too, and has no NextResponse.
  const to = (path: string) => new Response(null, { status: 307, headers: { location: new URL(path, appOrigin()).toString() } });
  if (!(await acceptInvitationOrSignOut(invitationId, h))) return to(`/accept-invitation/${invitationId}?error=invitation`);
  return to("/set-password");
}
