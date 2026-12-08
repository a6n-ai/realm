// Accounts are created on /subscribe's email step (email + 6-digit code, then the plan builder).
// The old phone + password form was a slower second path; old links and bookmarks land there.
export const signupTarget = (ref: string | undefined) => (ref ? `/subscribe?ref=${encodeURIComponent(ref)}` : "/subscribe");
