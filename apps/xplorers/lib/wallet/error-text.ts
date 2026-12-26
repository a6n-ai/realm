/**
 * For the @foundry/crm wallet forms. Every message that reaches them is already safe to read (masked on the server),
 * but only the message survives the trip. A TypeError is a failed fetch, so it gets the fallback.
 */
export const walletErrorText = (e: unknown): string =>
  e instanceof Error && !(e instanceof TypeError) && e.message ? e.message : "Couldn't save. Try again.";
