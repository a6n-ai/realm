import { describe, expect, it } from "vitest";
import { pinPublicEnv, resolvePublicEnv } from "../public-env";

// What the plugins do between the config runs: dotenv semantics, an existing variable (even empty) wins.
const loadEnvLocal = (env: Record<string, string | undefined>) => {
  for (const [k, v] of Object.entries({ NEXT_PUBLIC_SITE_URL: "http://localhost:3002", NEXT_PUBLIC_BETTER_AUTH_URL: "http://localhost:3002" })) {
    if (env[k] === undefined) env[k] = v;
  }
};

describe("public env for the Vite define", () => {
  it("build: the auth url is empty (same-origin) when unset, never the site url", () => {
    expect(resolvePublicEnv({ NEXT_PUBLIC_SITE_URL: "https://xplorers.a6n.ai" }, "build")).toEqual({ siteUrl: "https://xplorers.a6n.ai", authUrl: "" });
  });

  it("build without a site url fails", () => {
    expect(() => resolvePublicEnv({}, "build")).toThrow(/NEXT_PUBLIC_SITE_URL is required/);
  });

  it("dev: defaults to localhost and follows the site url", () => {
    expect(resolvePublicEnv({}, "serve")).toEqual({ siteUrl: "http://localhost:3002", authUrl: "http://localhost:3002" });
  });

  it("build: a .env.local loaded after the first config run is ignored on the re-run", () => {
    const env: Record<string, string | undefined> = { NEXT_PUBLIC_SITE_URL: "https://xplorers.a6n.ai" };
    const first = pinPublicEnv(env, "build");
    loadEnvLocal(env);
    expect(pinPublicEnv(env, "build")).toEqual(first);
    expect(first.authUrl).toBe("");
  });

  it("build: an auth url from the real environment is kept", () => {
    const env: Record<string, string | undefined> = { NEXT_PUBLIC_SITE_URL: "https://a.example", NEXT_PUBLIC_BETTER_AUTH_URL: "https://auth.example" };
    pinPublicEnv(env, "build");
    loadEnvLocal(env);
    expect(pinPublicEnv(env, "build").authUrl).toBe("https://auth.example");
  });

  it("serve leaves the environment alone so .env.local still drives dev", () => {
    const env: Record<string, string | undefined> = {};
    pinPublicEnv(env, "serve");
    expect(env).toEqual({});
  });
});
