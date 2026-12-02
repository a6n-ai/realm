import { ValidationError } from "@foundry/commons";
import type { ServiceAccount } from "./service-account";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

const b64url = (data: Uint8Array) => Buffer.from(data).toString("base64url");
const b64urlJson = (value: object) => b64url(Buffer.from(JSON.stringify(value)));

async function signingKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----|\s/g, "");
  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      Buffer.from(body, "base64"),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
  } catch {
    throw new ValidationError("The private key in this file cannot be read");
  }
}

export async function signAssertion(sa: ServiceAccount, scopes: string[], nowSec: number): Promise<string> {
  const key = await signingKey(sa.privateKey);
  const claims = { iss: sa.clientEmail, aud: GOOGLE_TOKEN_URL, scope: scopes.join(" "), iat: nowSec, exp: nowSec + 3600 };
  const input = `${b64urlJson({ alg: "RS256", typ: "JWT" })}.${b64urlJson(claims)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input));
  return `${input}.${b64url(new Uint8Array(signature))}`;
}

export async function fetchAccessToken(sa: ServiceAccount, scopes: string[], fetchImpl: typeof fetch = fetch): Promise<string> {
  const assertion = await signAssertion(sa, scopes, Math.floor(Date.now() / 1000));
  let res: Response;
  try {
    res = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ValidationError("Could not reach Google. Try again.");
  }
  const body = (await res.json().catch(() => null)) as { access_token?: string; error?: string; error_description?: string } | null;
  if (!res.ok || !body?.access_token) {
    throw new ValidationError(`Google refused the key: ${body?.error_description ?? body?.error ?? `HTTP ${res.status}`}`);
  }
  return body.access_token;
}
