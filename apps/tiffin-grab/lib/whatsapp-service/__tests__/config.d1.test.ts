import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKeyB64 } from "@foundry/commons/secret-box";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { manageHref, markDisconnected, saveService, serviceState, serviceStatus, setServiceOn } from "../config.d1";

const SECRETS = { accessToken: "EAAG-access-token", appSecret: "app-secret-value", verifyToken: "verify-token-value" };
const FULL = { e164: "+1 (647) 244-9813", phoneNumberId: "1065403", formId: "778899", ...SECRETS };
const passes = async () => ({ ok: true }) as const;

let h: Awaited<ReturnType<typeof openD1>>;
const savedKey = process.env.INTEGRATIONS_ENCRYPTION_KEY;
beforeAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = generateKeyB64();
  h = await openD1();
  await h.db.insert(s.app).values({ ...APP_DEFAULTS } as never);
});
afterAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = savedKey;
  await h.close();
});
const setBlob = (cfg: Record<string, unknown>) => h.db.update(s.app).set({ integrationsConfig: cfg } as never);
const blob = async () => (await h.db.select({ cfg: s.app.integrationsConfig }).from(s.app))[0]!.cfg as Record<string, unknown>;
beforeEach(() => setBlob({ whatsapp: { installed: true } }));

async function turnedOn() {
  await saveService(h.db, FULL);
  await setServiceOn(h.db, true, passes);
}

describe("WhatsApp self-service settings", () => {
  it("stores secrets sealed", async () => {
    await saveService(h.db, FULL);
    const raw = JSON.stringify(await blob());
    for (const secret of Object.values(SECRETS)) expect(raw).not.toContain(secret);
    const status = await serviceStatus(h.db);
    expect(status.saved).toEqual({ accessToken: true, appSecret: true, verifyToken: true });
    for (const secret of Object.values(SECRETS)) expect(JSON.stringify(status)).not.toContain(secret);
    expect(await serviceState(h.db)).toEqual({ state: "off", e164: "16472449813", phoneNumberId: "1065403", formId: "778899", ...SECRETS });
    expect((await blob()).whatsapp).toEqual({ installed: true });
  });

  it("keeps a saved secret when the field is sent blank", async () => {
    await saveService(h.db, FULL);
    await saveService(h.db, { accessToken: "", formId: "1234" });
    expect(await serviceState(h.db)).toMatchObject({ accessToken: SECRETS.accessToken, formId: "1234" });
  });

  it("refuses a secret without the encryption key, and reads as unset without it", async () => {
    await saveService(h.db, FULL);
    const key = process.env.INTEGRATIONS_ENCRYPTION_KEY;
    try {
      delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
      await expect(saveService(h.db, SECRETS)).rejects.toThrow("Server is missing INTEGRATIONS_ENCRYPTION_KEY");
      expect(await serviceState(h.db)).toEqual({ state: "unset" });
      process.env.INTEGRATIONS_ENCRYPTION_KEY = "short";
      await expect(saveService(h.db, SECRETS)).rejects.toThrow("not a valid 32-byte base64 key");
      expect(await serviceState(h.db)).toEqual({ state: "unset" });
    } finally {
      process.env.INTEGRATIONS_ENCRYPTION_KEY = key;
    }
  });

  it("cannot turn on until complete and checked", async () => {
    for (const missing of Object.keys(FULL)) {
      await setBlob({ whatsapp: { installed: true } });
      await saveService(h.db, { ...FULL, [missing]: "" });
      await expect(setServiceOn(h.db, true, passes), missing).rejects.toThrow();
      expect((await serviceState(h.db)).state, missing).not.toBe("on");
    }
    await saveService(h.db, FULL);
    await expect(setServiceOn(h.db, true, async () => ({ ok: false, reason: "The form is not published" }))).rejects.toThrow("The form is not published");
    expect((await serviceState(h.db)).state).toBe("off");
    await setServiceOn(h.db, true, passes);
    expect((await serviceState(h.db)).state).toBe("on");
    await setServiceOn(h.db, false, passes);
    expect((await serviceState(h.db)).state).toBe("off");
  });

  it("turns off when a required value is cleared", async () => {
    await turnedOn();
    await saveService(h.db, { formId: "" });
    await saveService(h.db, { formId: "778899" });
    expect((await serviceState(h.db)).state).toBe("off");
  });

  it("rejects a number wa.me cannot open", async () => {
    await expect(saveService(h.db, { e164: "12" })).rejects.toThrow("country code");
  });

  it("uninstalling WhatsApp turns it off", async () => {
    await turnedOn();
    await setBlob({ ...(await blob()), whatsapp: { installed: false } });
    expect((await serviceState(h.db)).state).toBe("off");
    expect((await serviceStatus(h.db)).on).toBe(false);
    await expect(setServiceOn(h.db, true, passes)).rejects.toThrow();
  });

  it("manageHref is null unless on", async () => {
    expect(await manageHref(h.db)).toBeNull();
    await saveService(h.db, FULL);
    expect(await manageHref(h.db)).toBeNull();
    await setServiceOn(h.db, true, passes);
    const url = new URL((await manageHref(h.db))!);
    expect(url.origin + url.pathname).toBe("https://wa.me/16472449813");
    expect(url.searchParams.get("text")).toBe("Manage my tiffins");
  });

  it("a disconnected number turns it off", async () => {
    await turnedOn();
    await markDisconnected(h.db, "PARTNER_REMOVED");
    expect((await serviceState(h.db)).state).toBe("off");
    expect((await serviceStatus(h.db)).disconnected).toBe("PARTNER_REMOVED");
    await setServiceOn(h.db, true, passes);
    expect((await serviceState(h.db)).state).toBe("on");
    expect((await serviceStatus(h.db)).disconnected).toBeNull();
  });

  it("stays on when a save changes nothing that was checked", async () => {
    await turnedOn();
    await saveService(h.db, { ...FULL, e164: "+1 647-244-9813", accessToken: "" });
    await saveService(h.db, FULL);
    await saveService(h.db, { appSecret: "another-app-secret", verifyToken: "another-verify-token" });
    expect(await serviceState(h.db)).toMatchObject({ state: "on", appSecret: "another-app-secret", verifyToken: "another-verify-token" });
  });

  it.each([
    ["e164", "14165550100"],
    ["phoneNumberId", "222"],
    ["formId", "333"],
    ["accessToken", "EAAG-new-token"],
  ])("turns off when %s changes", async (key, value) => {
    await turnedOn();
    await saveService(h.db, { [key]: value });
    expect(await serviceState(h.db)).toMatchObject({ state: "off", [key]: value });
  });

  it.each([null, "PARTNER_REMOVED"])("keeps a disconnect that arrives during the check (earlier: %s)", async (earlier) => {
    await saveService(h.db, FULL);
    if (earlier) await markDisconnected(h.db, earlier);
    const on = setServiceOn(h.db, true, async () => {
      await markDisconnected(h.db, "PARTNER_REMOVED");
      return { ok: true };
    });
    await expect(on).rejects.toThrow("while checking");
    expect((await serviceState(h.db)).state).toBe("off");
    expect((await serviceStatus(h.db)).disconnected).toBe("PARTNER_REMOVED");
  });

  it("refuses to turn on when a checked value changes during the check", async () => {
    await saveService(h.db, FULL);
    const on = setServiceOn(h.db, true, async () => {
      await saveService(h.db, { phoneNumberId: "222" });
      return { ok: true };
    });
    await expect(on).rejects.toThrow("while checking");
    expect(await serviceState(h.db)).toMatchObject({ state: "off", phoneNumberId: "222" });
  });

  it("does not let an overlapping save turn it back on after a disconnect", async () => {
    for (let i = 0; i < 5; i++) {
      await setBlob({ whatsapp: { installed: true } });
      await turnedOn();
      await Promise.all([saveService(h.db, { appSecret: `secret-${i}` }), markDisconnected(h.db, "PARTNER_REMOVED")]);
      expect(await serviceState(h.db)).toMatchObject({ state: "off", appSecret: `secret-${i}` });
      expect((await serviceStatus(h.db)).disconnected).toBe("PARTNER_REMOVED");
    }
  });

  it.each(["EAAG-abc\ndef", "EAAG abc", "EAAG\u0000abc", "EAAG\u200babc"])("refuses a secret with characters that cannot be in it: %j", async (bad) => {
    const error = await saveService(h.db, { accessToken: bad }).catch((e: Error) => e);
    expect((error as Error).message).toContain("spaces or hidden characters");
    expect((error as Error).message).not.toContain("EAAG");
    expect((await serviceStatus(h.db)).saved.accessToken).toBe(false);
  });
});
