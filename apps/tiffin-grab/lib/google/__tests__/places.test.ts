import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testKey } from "./test-key";

const account = vi.fn();
vi.mock("../config", () => ({ googleConnection: { account: () => account() } }));

const { fetchPlaceSummary } = await import("../places");
const { GOOGLE_TOKEN_URL } = await import("../token");

const sa = { projectId: "tg-project", clientEmail: "bot@tg-project.iam.gserviceaccount.com", privateKey: (await testKey()).pem };
const summary = { rating: 4.8, total: 20, reviews: [], attributionUrl: "https://maps.google.com/x" };
const google = vi.fn();

beforeEach(() => {
  account.mockReset().mockResolvedValue(sa);
  google.mockReset().mockImplementation(async (url: string) =>
    url === GOOGLE_TOKEN_URL
      ? Response.json({ access_token: "tok" })
      : Response.json({ rating: 4.8, userRatingCount: 20, googleMapsUri: "https://maps.google.com/x" }),
  );
  vi.stubGlobal("fetch", google);
});
afterEach(() => vi.unstubAllGlobals());

describe("fetchPlaceSummary", () => {
  it("ignores a leftover GOOGLE_PLACES_API_KEY", async () => {
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "old-key");
    await expect(fetchPlaceSummary("P")).resolves.toEqual(summary);
    expect(account).toHaveBeenCalled();
    expect(JSON.stringify(google.mock.calls)).not.toContain("old-key");
    vi.unstubAllEnvs();
  });

  it("calls Places as the connected project", async () => {
    await expect(fetchPlaceSummary("a/b")).resolves.toEqual(summary);
    expect(google).toHaveBeenCalledTimes(2);
    const [tokenUrl, tokenInit] = google.mock.calls[0];
    expect(tokenUrl).toBe(GOOGLE_TOKEN_URL);
    const claims = JSON.parse(Buffer.from((tokenInit.body as URLSearchParams).get("assertion")!.split(".")[1], "base64url").toString());
    expect(claims.scope).toBe("https://www.googleapis.com/auth/cloud-platform");
    const [url, init] = google.mock.calls[1];
    expect(url).toBe("https://places.googleapis.com/v1/places/a%2Fb");
    expect(init.headers).toEqual({
      Authorization: "Bearer tok",
      "X-Goog-User-Project": "tg-project",
      "X-Goog-FieldMask": "rating,userRatingCount,googleMapsUri,reviews",
    });
  });

  it("returns null without a connection", async () => {
    account.mockResolvedValue(null);
    await expect(fetchPlaceSummary("P")).resolves.toBeNull();
    expect(google).not.toHaveBeenCalled();
  });

  it("passes on Google's reason when Places refuses, without the token", async () => {
    google.mockImplementation(async (url: string) =>
      url === GOOGLE_TOKEN_URL
        ? Response.json({ access_token: "secret-token" })
        : Response.json({ error: { message: "Places API (New) has not been used in project." } }, { status: 403 }),
    );
    const error = (await fetchPlaceSummary("P").catch((e: Error) => e)) as Error;
    expect(error.message).toBe("Google Places refused the request: Places API (New) has not been used in project.");
    expect(error.message).not.toContain("secret-token");
  });
});
