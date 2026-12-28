import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyB64 } from "@foundry/commons/secret-box";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { saveService } from "../config.d1";

// Outside a Start request a server function cannot be called, so this runs its real validator and handler directly.
vi.mock("@tanstack/react-start", async (original) => ({
  ...(await original<object>()),
  createServerFn: () => ({
    validator: (validate: (raw: unknown) => unknown) => ({ handler: (run: (ctx: { data: unknown }) => unknown) => ({ data }: { data: unknown }) => run({ data: validate(data) }) }),
  }),
}));
const guard = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/src/lib/guarded", () => ({ guard }));

import { loadWhatsApp } from "@/src/lib/whatsapp.fns";

const SECRETS = { accessToken: "EAAG-access-token", appSecret: "app-secret-value", verifyToken: "verify-token-value" };
const saved = { key: process.env.INTEGRATIONS_ENCRYPTION_KEY, url: process.env.BETTER_AUTH_URL };
const restore = (name: string, value: string | undefined) => (value === undefined ? delete process.env[name] : (process.env[name] = value));
const load = (site?: string) => loadWhatsApp({ data: site } as never);

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = generateKeyB64();
  process.env.BETTER_AUTH_URL = "https://app.tiffingrab.ca";
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ ...APP_DEFAULTS, integrationsConfig: { whatsapp: { installed: true } } } as never);
  await saveService(h.db, { e164: "+16472449813", phoneNumberId: "1065403", formId: "778899", ...SECRETS });
});
beforeEach(() => void guard.mockClear());
afterAll(async () => {
  restore("INTEGRATIONS_ENCRYPTION_KEY", saved.key);
  restore("BETTER_AUTH_URL", saved.url);
  bindDbForTests(null);
  await h.close();
});

describe("WhatsApp settings loader", () => {
  it("sends the self-service data and the webhook address of the app host for TiffinGrab, without a secret", async () => {
    const data = await load();
    expect(guard).toHaveBeenCalledWith({ settings: ["read"] });
    // The main domain redirects this path, and Meta does not follow redirects.
    expect(data.service).toMatchObject({ on: false, formId: "778899", manageLink: null, webhookUrl: "https://app.tiffingrab.ca/api/webhooks/whatsapp" });
    for (const secret of Object.values(SECRETS)) expect(JSON.stringify(data)).not.toContain(secret);
  });

  it("sends no self-service data for HealthGrab", async () => {
    const data = await load("healthgrab");
    expect(data).toMatchObject({ site: "healthgrab", service: null });
    expect(JSON.stringify(data)).not.toContain("778899");
  });

  it("sends nothing to someone the guard refuses", async () => {
    guard.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(load()).rejects.toThrow("Forbidden");
  });
});
