// Relay answers a refusal with a short code as the error message; these are the words an operator reads for the ones
// a campaign screen can meet. Same words as TiffinGrab's; move both to one package when a third client needs them.
const COPY: Readonly<Record<string, string>> = {
  "not found": "That campaign no longer exists. Go back to the list and try again.",
  "invalid input": "Some details are missing or not valid. Check the form and try again.",
  "campaign not editable": "Only draft campaigns can be changed. This one has already been scheduled or sent.",
  "campaign not ready": "This campaign is not ready to send. Check the sender, subject, message and audience.",
  "unknown merge field": "The message uses a merge field that doesn't exist. Check the merge field list.",
  "sender not verified": "Choose a From address on a verified domain.",
  sender_not_verified: "Choose a From address on a verified domain.",
  "invalid schedule": "Pick a time within the next year, not in the past.",
  "could not schedule": "The campaign could not be scheduled. Try again in a moment.",
  "campaign not scheduled": "This campaign is no longer scheduled. Refresh to see its current status.",
  "campaign not sending": "This campaign is no longer sending. Refresh to see its current status.",
  "campaign not paused": "This campaign is no longer paused. Refresh to see its current status.",
  "campaign not cancellable": "This campaign can no longer be cancelled. Refresh to see its current status.",
  "app archived": "This Relay app is archived. Ask an admin to restore it.",
  quota_exceeded: "This workspace has used its monthly send limit. Try again next month.",
  "rate limited": "Too many requests. Wait a moment and try again.",
};

export const RELAY_BUSY = "Relay could not do that. Try again in a moment.";

export const isNotFound = (e: unknown) => e instanceof Error && e.message === "not found";

export function relayFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  const copy = COPY[message];
  if (!copy) console.error("[campaigns] unexpected Relay failure", message || error);
  return copy ?? RELAY_BUSY;
}
