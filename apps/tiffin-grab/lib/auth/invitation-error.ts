// Where the magic link sends someone back: a dead invitation (from ./complete) or a spent or expired link
// (better-auth's ?error=INVALID_TOKEN). The invitation is never looked up here: the invitee has no session yet.
const INVITATION = "This invitation is no longer valid. Contact your admin for a new one.";
const LINK_EXPIRED = "That link has expired or was already used. Enter your email to get a code instead.";

export const invitationError = (error: string | undefined) => (!error ? null : error === "invitation" ? INVITATION : LINK_EXPIRED);
