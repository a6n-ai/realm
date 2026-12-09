/** The page names only the visitor's own email; a visitor without a session goes to sign in. */
export function noAccessPageData(session: { user: { email: string } } | null): { redirectTo: string } | { email: string } {
  return session?.user ? { email: session.user.email } : { redirectTo: "/login" };
}
