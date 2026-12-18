import { handleReviewUnsubscribe } from "@foundry/google-reviews";
import { db } from "@/db/d1/client";
import { reviewNudgeStoreD1 } from "@/lib/notifications/review-nudge.service.d1";
import { authSecret } from "@/lib/runtime/env";

// Unauthenticated by design — the guest email inbox is the only "session" this
// link has. The signed token is the auth; no login required, no error surfaced
// for a bad token (see handleReviewUnsubscribe — never reveals whether the
// address exists or the token was valid).
export const dynamic = "force-dynamic";

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const secret = authSecret("review-nudge");
  if (secret) {
    await handleReviewUnsubscribe({
      email: url.searchParams.get("email"),
      token: url.searchParams.get("token"),
      secret,
      nudgeStore: reviewNudgeStoreD1(db),
    });
  }

  return new Response(
    "You won't receive any more review requests from TiffinGrab for this address.",
    { headers: { "content-type": "text/plain; charset=utf-8" } },
  );
}

export const GET = handle;
