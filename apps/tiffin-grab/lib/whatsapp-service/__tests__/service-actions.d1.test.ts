import { inspect } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyB64 } from "@foundry/commons/secret-box";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";
import { markDisconnected, serviceState, serviceStatus } from "../config.d1";

// The real actions, guard and settings on D1; only who is signed in, and Meta, are faked.
let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { checkWhatsAppService, saveWhatsAppService, setWhatsAppServiceOn } from "@/app/(dashboard)/dashboard/settings/whatsapp/service-actions";

const SECRETS = { accessToken: "EAAG-access-token", appSecret: "app-secret-value", verifyToken: "verify-token-value" };
const FULL = { e164: "+1 (647) 244-9813", phoneNumberId: "1065403", formId: "778899", ...SECRETS };
const BLANK = { accessToken: "", appSecret: "", verifyToken: "" };

let h: Awaited<ReturnType<typeof openD1>>;
let staff: string;
let customer: string;
let packer: string;
let org: string;
const savedKey = process.env.INTEGRATIONS_ENCRYPTION_KEY;
const session = (id: string, role: string) => ({ user: { id, role, platformRole: null }, session: { activeOrganizationId: org } });

beforeAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = generateKeyB64();
  h = await openD1();
  bindDbForTests(h.db);
  await h.db.insert(s.app).values({ ...APP_DEFAULTS } as never).onConflictDoNothing();
  const seeded = await seedRows(h.db, [{ date: "2030-03-01" }]);
  org = seeded.org.id;
  customer = seeded.order.userId!;
  staff = (await seedRows(h.db, [{ date: "2030-03-02" }])).order.userId!;
  await h.db.insert(s.member).values({ organizationId: org, userId: staff, role: "owner" } as never);
  packer = (await seedRows(h.db, [{ date: "2030-03-03" }])).order.userId!;
  await h.db.insert(s.member).values({ organizationId: org, userId: packer, role: "member" } as never);
});
afterAll(async () => {
  process.env.INTEGRATIONS_ENCRYPTION_KEY = savedKey;
  bindDbForTests(null);
  await h.close();
});

const meta = vi.fn<typeof fetch>();
/** Meta answers for the saved number and a published form, unless `form` or `status` says otherwise. */
const metaSays = ({ form = "PUBLISHED", status = 200 } = {}) =>
  meta.mockImplementation(async (url) =>
    Response.json(
      status !== 200 ? { error: { code: 190, message: `Bad token ${SECRETS.accessToken}` } } : String(url).includes("display_phone_number") ? { display_phone_number: "+1 647-244-9813" } : { status: form },
      { status },
    ),
  );
const logged: unknown[] = [];

beforeEach(async () => {
  await h.db.update(s.app).set({ integrationsConfig: { whatsapp: { installed: true } } } as never);
  await h.db.delete(s.auditLog);
  current = session(staff, "member");
  metaSays();
  vi.stubGlobal("fetch", meta);
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...a) => void logged.push(a));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  meta.mockReset();
});

const audits = async () => (await h.db.select().from(s.auditLog)).map((a) => ({ changes: a.changes as Record<string, unknown>, createdBy: a.createdBy }));
const changes = async () => (await audits()).map((a) => a.changes);

describe("WhatsApp self-service settings actions", () => {
  it("rejects anyone without settings:write, and changes nothing", async () => {
    for (const who of [session(packer, "member"), session(customer, "user"), null]) {
      current = who;
      for (const call of [() => saveWhatsAppService(FULL), () => setWhatsAppServiceOn(true), () => checkWhatsAppService()]) {
        expect(await call()).toHaveProperty("error");
      }
    }
    expect(await serviceState(h.db)).toEqual({ state: "unset" });
    expect(await audits()).toEqual([]);
    expect(meta).not.toHaveBeenCalled();
  });

  it("keeps the saved secret when a secret field is blank", async () => {
    await saveWhatsAppService(FULL);
    expect(await saveWhatsAppService({ ...FULL, ...BLANK, formId: "1234" })).toEqual({ ok: true, turnedOff: false });
    expect(await serviceState(h.db)).toMatchObject({ ...SECRETS, formId: "1234" });
  });

  it("changes only the fields that were sent", async () => {
    await saveWhatsAppService(FULL);
    await setWhatsAppServiceOn(true);
    expect(await saveWhatsAppService({ appSecret: "another-app-secret" })).toEqual({ ok: true, turnedOff: false });
    expect(await serviceState(h.db)).toMatchObject({ state: "on", formId: "778899", appSecret: "another-app-secret" });
  });

  it("audits the names of the fields that really changed, never a value", async () => {
    await saveWhatsAppService(FULL);
    await saveWhatsAppService({ ...FULL, formId: "1234", appSecret: "another-app-secret" });
    await saveWhatsAppService({ ...FULL, formId: "1234", appSecret: "" });
    expect(await audits()).toEqual([
      { changes: { _action: "whatsapp_service_settings", changed: ["e164", "phoneNumberId", "formId", "accessToken", "appSecret", "verifyToken"] }, createdBy: staff },
      { changes: { _action: "whatsapp_service_settings", changed: ["formId", "appSecret"] }, createdBy: staff },
    ]);
  });

  it("audits each real turn on and off, also when a save turns it off", async () => {
    await saveWhatsAppService(FULL);
    await h.db.delete(s.auditLog);
    expect(await setWhatsAppServiceOn(true)).toEqual({ ok: true });
    expect((await serviceStatus(h.db)).on).toBe(true);
    expect(await setWhatsAppServiceOn(true)).toEqual({ ok: true });
    expect(await saveWhatsAppService({ phoneNumberId: "222" })).toEqual({ ok: true, turnedOff: true });
    expect((await serviceStatus(h.db)).on).toBe(false);
    expect(await setWhatsAppServiceOn(false)).toEqual({ ok: true });
    expect(await changes()).toEqual([
      { _action: "whatsapp_service_switch", on: true },
      { _action: "whatsapp_service_settings", changed: ["phoneNumberId"] },
      { _action: "whatsapp_service_switch", on: false },
    ]);
  });

  it("leaves the switch off when the check fails, and says why", async () => {
    await saveWhatsAppService(FULL);
    await h.db.delete(s.auditLog);
    metaSays({ form: "DRAFT" });
    expect(await setWhatsAppServiceOn(true)).toMatchObject({ error: "The form is not published. Publish it in WhatsApp Manager." });
    expect((await serviceStatus(h.db)).on).toBe(false);
    expect(await audits()).toEqual([]);
    expect(await checkWhatsAppService()).toEqual({ ok: true, passed: false, reason: "The form is not published. Publish it in WhatsApp Manager." });
  });

  it("refuses a phone number ID of another number", async () => {
    await saveWhatsAppService({ ...FULL, e164: "+1 416 555 0100" });
    expect(await setWhatsAppServiceOn(true)).toMatchObject({ error: "This phone number ID belongs to a different number." });
  });

  it("checks the settings saved at that moment, and asks for them first when some are missing", async () => {
    expect(await checkWhatsAppService()).toMatchObject({ ok: true, passed: false, reason: expect.stringContaining("Save") });
    await saveWhatsAppService({ ...FULL, formId: "" });
    expect(await checkWhatsAppService()).toMatchObject({ ok: true, passed: false, reason: expect.stringContaining("Save") });
    expect(meta).not.toHaveBeenCalled();
    await saveWhatsAppService({ ...FULL, formId: "999" });
    expect(await checkWhatsAppService()).toEqual({ ok: true, passed: true });
    expect(String(meta.mock.calls.at(-1)![0])).toContain("/999?");
    expect((await serviceStatus(h.db)).on).toBe(false);
  });

  it("does not turn on when Meta disconnects the number during the check", async () => {
    await saveWhatsAppService(FULL);
    meta.mockImplementationOnce(async () => {
      await markDisconnected(h.db, "PARTNER_REMOVED");
      return Response.json({ display_phone_number: "+1 647-244-9813" });
    });
    expect(await setWhatsAppServiceOn(true)).toHaveProperty("error");
    expect(await serviceStatus(h.db)).toMatchObject({ on: false, disconnected: "PARTNER_REMOVED" });
  });

  it.each([
    ["e164", "12"],
    ["accessToken", "EAAG with space"],
    ["verifyToken", "two words"],
    ["phoneNumberId", "EAAG-access-token"],
    ["formId", "77 88"],
  ])("names the field an error belongs to (%s)", async (field, value) => {
    const res = await saveWhatsAppService({ ...FULL, [field]: value });
    expect(res).toMatchObject({ error: expect.any(String), errorCode: field });
    expect(JSON.stringify(res)).not.toContain(value);
    expect(await serviceState(h.db)).toEqual({ state: "unset" });
  });

  it("never returns, audits or logs a secret", async () => {
    const seen: unknown[] = [];
    seen.push(await saveWhatsAppService(FULL), await setWhatsAppServiceOn(true), await checkWhatsAppService());
    metaSays({ status: 401 });
    seen.push(await checkWhatsAppService(), await setWhatsAppServiceOn(true), await saveWhatsAppService({ ...FULL, accessToken: `${SECRETS.accessToken} x` }));
    const all = inspect([seen, await audits(), logged], { depth: null, maxStringLength: null });
    for (const secret of Object.values(SECRETS)) expect(all).not.toContain(secret);
  });
});
