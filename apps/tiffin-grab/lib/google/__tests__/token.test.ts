import { beforeAll, describe, expect, it, vi } from "vitest";
import { parseServiceAccount, type ServiceAccount } from "../service-account";
import { fetchAccessToken, GOOGLE_TOKEN_URL, signAssertion } from "../token";
import { testKey } from "./test-key";

let key: Awaited<ReturnType<typeof testKey>>;
let sa: ServiceAccount;
beforeAll(async () => {
  key = await testKey();
  sa = { projectId: "tg-project", clientEmail: "bot@tg-project.iam.gserviceaccount.com", privateKey: key.pem };
});

const file = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "service_account",
    project_id: "tg-project",
    client_email: "bot@tg-project.iam.gserviceaccount.com",
    private_key: key.pem,
    token_uri: "https://evil.example/token",
    ...patch,
  });

describe("parseServiceAccount", () => {
  it("keeps the three fields and drops the rest, token_uri included", () => {
    expect(parseServiceAccount(file())).toEqual(sa);
  });

  it.each([
    ["non-JSON", () => "not json", /not JSON/],
    ["an OAuth client file", () => JSON.stringify({ web: {} }), /service account/],
    ["a missing project", () => file({ project_id: undefined }), /project_id/],
    ["a foreign email", () => file({ client_email: "a@gmail.com" }), /client_email/],
    ["a key without the PEM header", () => file({ private_key: "abc" }), /private_key/],
    ["an oversized file", () => file({ pad: "x".repeat(20_000) }), /too large/],
  ])("refuses %s", (_name, input, message) => {
    expect(() => parseServiceAccount(input())).toThrow(message);
  });
});

const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());

describe("signAssertion", () => {
  it("signs an RS256 JWT for the token endpoint", async () => {
    const jwt = await signAssertion(sa, ["scope-a", "scope-b"], 1_000);
    const [header, claims, signature] = jwt.split(".");
    expect(decode(header)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(decode(claims)).toEqual({ iss: sa.clientEmail, aud: GOOGLE_TOKEN_URL, scope: "scope-a scope-b", iat: 1_000, exp: 4_600 });
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key.publicKey,
      Buffer.from(signature, "base64url"),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    expect(ok).toBe(true);
  });

  it("refuses a key it cannot read", async () => {
    const broken = { ...sa, privateKey: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n" };
    await expect(signAssertion(broken, ["s"], 0)).rejects.toThrow("The private key in this file cannot be read");
  });
});

describe("fetchAccessToken", () => {
  it("exchanges the assertion at Google's endpoint", async () => {
    const fetchImpl = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ access_token: "tok" }));
    await expect(fetchAccessToken(sa, ["s"], fetchImpl as unknown as typeof fetch)).resolves.toBe("tok");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(GOOGLE_TOKEN_URL);
    expect(init.method).toBe("POST");
    const body = init.body as URLSearchParams;
    expect(body.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(body.get("assertion")?.split(".")).toHaveLength(3);
  });

  it("reports Google's reason without the assertion or key", async () => {
    let sent = "";
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent = (init.body as URLSearchParams).get("assertion")!;
      return Response.json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, { status: 400 });
    }) as unknown as typeof fetch;
    const error = await fetchAccessToken(sa, ["s"], fetchImpl).catch((e: Error) => e);
    expect((error as Error).message).toContain("Invalid JWT Signature.");
    expect((error as Error).message).not.toContain(sent);
    expect((error as Error).message).not.toContain("PRIVATE KEY");
  });

  it("reports an unreachable Google", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(fetchAccessToken(sa, ["s"], down)).rejects.toThrow("Could not reach Google");
  });
});
