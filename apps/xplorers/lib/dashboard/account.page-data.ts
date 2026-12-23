import { googleSignInEnabled } from "@foundry/auth";
import { hasGoogleLinked } from "@/lib/auth/google-link";

/** The staff session's own record: the name comes from the layout's user read. */
export async function dashboardAccountPageData(user: { publicId: string; name: string | null; email: string; role: string }) {
  const google = googleSignInEnabled() ? { connected: await hasGoogleLinked(user.publicId) } : null;
  return { name: user.name, email: user.email, role: user.role, google };
}
