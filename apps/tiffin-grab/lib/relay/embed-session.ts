import { ForbiddenError } from "@foundry/commons";
import { Relay, RelayError } from "@relay/sdk";
import type { Brand } from "@/src/lib/relay-embed.fns";
import { grantsFor } from "./embed-grants";

export type EmbedErrorCode = "origin_not_allowed" | "not_configured" | "refused";

/** What Relay answers when the page's origin is not registered for the app; it sends no code field, the message is the code. */
const RELAY_REFUSALS: Readonly<Record<string, EmbedErrorCode>> = { "origin not registered": "origin_not_allowed" };

export class EmbedSessionError extends Error {
  constructor(readonly code: EmbedErrorCode) {
    super(`Relay session ${code}`);
    this.name = "EmbedSessionError";
  }
}

export type Keys = { RELAY_API_KEY?: string; RELAY_API_KEY_HEALTH?: string };

export const keyFor = (brand: Brand, env: Keys): string | undefined => (brand === "health" ? env.RELAY_API_KEY_HEALTH : env.RELAY_API_KEY);

export async function mintEmbedSession(input: {
  brand: Brand;
  notification: readonly string[];
  subjectId: string;
  origin: string;
  env: Keys;
  fetch?: typeof fetch;
}): Promise<{ token: string; expiresAt: number }> {
  const grants = grantsFor(input.notification);
  if (!grants) throw new ForbiddenError();
  const apiKey = keyFor(input.brand, input.env);
  if (!apiKey) throw new EmbedSessionError("not_configured");
  try {
    const { token, expiresAt } = await new Relay({ apiKey, fetch: input.fetch }).sessions.create({
      subject: { id: input.subjectId },
      grants,
      origin: input.origin,
    });
    return { token, expiresAt };
  } catch (err) {
    // Only the status and an allow-listed code leave here: Relay's message can carry detail the browser must not see.
    const status = err instanceof RelayError ? err.status : 0;
    console.error("[relay-embed] session refused", { brand: input.brand, status });
    throw new EmbedSessionError(err instanceof RelayError && Object.hasOwn(RELAY_REFUSALS, err.message) ? RELAY_REFUSALS[err.message]! : "refused");
  }
}
