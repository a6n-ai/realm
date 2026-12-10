import { ForbiddenError } from "@foundry/commons";
import { Relay, RelayError } from "@relay/sdk";
import { grantsFor } from "./embed-grants";

export type Brand = "tiffin" | "health";

export class RelayNotConfiguredError extends Error {
  constructor(brand: Brand) {
    super(`Relay is not configured for ${brand}`);
    this.name = "RelayNotConfiguredError";
  }
}

type Keys = { RELAY_API_KEY?: string; RELAY_API_KEY_HEALTH?: string };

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
  const apiKey = input.brand === "health" ? input.env.RELAY_API_KEY_HEALTH : input.env.RELAY_API_KEY;
  if (!apiKey) throw new RelayNotConfiguredError(input.brand);
  try {
    const { token, expiresAt } = await new Relay({ apiKey, fetch: input.fetch }).sessions.create({
      subject: { id: input.subjectId },
      grants,
      origin: input.origin,
    });
    return { token, expiresAt };
  } catch (err) {
    // The SDK scrubs the key from its messages, but the log carries only the status and code, never the message.
    const status = err instanceof RelayError ? err.status : 0;
    const code = err instanceof RelayError ? err.code : undefined;
    console.error("[relay-embed] session refused", { brand: input.brand, status, code });
    throw new Error("Relay refused the session");
  }
}
