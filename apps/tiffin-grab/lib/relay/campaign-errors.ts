// Relay answers a refusal with a short code as the error message; these are the words an operator reads for the ones
// a campaign screen can meet. Anything else is Relay's or the network's fault and reads as a retry.
const COPY: Readonly<Record<string, string>> = {
  "not found": "That campaign no longer exists. Go back to the list and try again.",
  "invalid input": "Some details are missing or not valid. Check the form and try again.",
  "campaign not editable": "Only draft campaigns can be changed. This one has already been scheduled or sent.",
  "campaign not ready": "This campaign is not ready to send. Check the sender, subject, message and audience.",
  "unknown merge field": "The message uses a merge field that doesn't exist. Check the merge field list.",
  "sender not verified": "Choose a From address on a verified domain.",
  sender_not_verified: "Choose a From address on a verified domain.",
  "campaign changed": "Someone else changed this campaign. Reload it to see their version.",
  "nothing to undo": "There is nothing to undo.",
  "email too large": "This email is too large. Remove some content and try again.",
  "image too large": "This image is over 5 MB. Choose a smaller one.",
  "not an image": "Use a PNG, JPEG, GIF or WebP image.",
  "reply-to not valid": "Enter a valid Reply-To address.",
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

// "campaign not ready" arrives with what is missing after it: "campaign not ready: from_missing, subject_missing".
const NOT_READY = "campaign not ready: ";
const MISSING: Readonly<Record<string, string>> = {
  from_missing: "Choose a From address",
  subject_missing: "Add a subject",
  html_missing: "Add the email body",
  text_missing: "Add the plain text body",
  audience_empty: "Choose who receives it",
  audience_hook_missing: "Ask an admin to connect the audience in Relay",
  data_fields_need_hook: "{{data.*}} fields need a customer audience",
  unsubscribe_missing: "Add {{unsubscribe_url}} to the email as the unsubscribe link",
  postal_address_missing: "Add your postal address in Relay settings",
};

function notReady(message: string): string | undefined {
  if (!message.startsWith(NOT_READY)) return undefined;
  const missing = message.slice(NOT_READY.length).split(", ").flatMap((code) => MISSING[code] ?? []);
  return missing.length > 0 ? `This campaign is not ready to send. ${missing.join(". ")}.` : COPY["campaign not ready"];
}

export const RELAY_BUSY = "Relay could not do that. Try again in a moment.";

export function relayFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  const copy = COPY[message] ?? notReady(message);
  if (!copy) console.error("[relay-campaigns] unexpected failure", message || error);
  return copy ?? RELAY_BUSY;
}

const LIST_COPY: Readonly<Record<string, { error: string; status: number }>> = {
  "not found": { error: "List not found", status: 404 },
  "invalid input": { error: "Some details are missing or not valid. Check the form and try again.", status: 400 },
  "segment in use": { error: "A campaign that is scheduled, sending or paused uses this list. Cancel or finish it first.", status: 409 },
  "app archived": { error: "This Relay app is archived. Ask an admin to restore it.", status: 409 },
};

/** The same refusals as words for the list screens. */
export function listFailure(error: unknown): { error: string; status: number } {
  return LIST_COPY[error instanceof Error ? error.message : ""] ?? { error: RELAY_BUSY, status: 502 };
}
