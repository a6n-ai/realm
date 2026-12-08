// Accounts are created on /subscribe's email step; old /signup links and bookmarks land there.
export const signupTarget = (ref: string | undefined) => (ref ? `/subscribe?ref=${encodeURIComponent(ref)}` : "/subscribe");
