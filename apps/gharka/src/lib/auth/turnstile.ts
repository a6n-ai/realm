import type { Env } from "../../env";
import { readSecret } from "../secrets";

// Fails closed: no site key, no secret, no token, or any siteverify problem is a refusal.
export async function verifyTurnstile(
  env: Pick<Env, "TURNSTILE_SITE_KEY" | "TURNSTILE_SECRET_KEY">,
  token: string,
  ip: string,
): Promise<boolean> {
  try {
    const secret = await readSecret(env.TURNSTILE_SECRET_KEY);
    if (!secret || !env.TURNSTILE_SITE_KEY || !token) return false;
    const body = new FormData();
    body.set("secret", secret);
    body.set("response", token);
    if (ip !== "unknown") body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    return res.ok && ((await res.json()) as { success?: unknown }).success === true;
  } catch (err) {
    console.error("turnstile verification failed", err);
    return false;
  }
}
