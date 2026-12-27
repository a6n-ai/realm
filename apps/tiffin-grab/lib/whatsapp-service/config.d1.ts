// Self-service on the shared TiffinGrab number: what it needs to talk to Meta, and whether it is on.
import { z } from "zod";
import { ValidationError } from "@foundry/commons";
import { envelopeSchema, integrationSlice } from "@foundry/commons/plugin-kit";
import { sealedSecret } from "@foundry/commons/secret-box";
import { E164_RE, normalizeE164, whatsappHref } from "@foundry/whatsapp";
import { WHATSAPP_KEY } from "@foundry/whatsapp/plugin";
import type { Db } from "@/db/d1/client";
import { getIntegrationsConfig, integrationsKeyStore } from "@/lib/payments/integrations-config.d1";
import { integrationsMasterKey } from "@/lib/runtime/env";
import { MANAGE_TEXT } from "./replies";

const KEY = "whatsappService";

const schema = z.object({
  // Required by integrationSlice. This is not a marketplace plugin: it follows WhatsApp's install, and `on` is its switch.
  installed: z.boolean().default(false),
  on: z.boolean().default(false),
  e164: z.string().default(""),
  phoneNumberId: z.string().default(""),
  formId: z.string().default(""),
  accessToken: envelopeSchema.nullable().default(null),
  appSecret: envelopeSchema.nullable().default(null),
  verifyToken: envelopeSchema.nullable().default(null),
  disconnected: z.string().nullable().default(null),
});

export type ServiceSecrets = { accessToken: string; appSecret: string; verifyToken: string };
export type ServiceState =
  | { state: "unset" }
  | ({ state: "off" | "on"; phoneNumberId: string; formId: string; e164: string } & ServiceSecrets);

const SECRET_KEYS = ["accessToken", "appSecret", "verifyToken"] as const;
const sealers = {
  accessToken: sealedSecret("whatsappService.accessToken", integrationsMasterKey),
  appSecret: sealedSecret("whatsappService.appSecret", integrationsMasterKey),
  verifyToken: sealedSecret("whatsappService.verifyToken", integrationsMasterKey),
};

const slice = (db: Db) => integrationSlice(KEY, schema, { store: integrationsKeyStore(db, KEY) });

/** One uncached read, so a change to the switch applies to the next message. */
async function load(db: Db) {
  const all = (await getIntegrationsConfig(db)) as Record<string, unknown>;
  const cfg = slice(db).parse(all[KEY]);
  const secrets = {
    accessToken: sealers.accessToken.open(cfg.accessToken),
    appSecret: sealers.appSecret.open(cfg.appSecret),
    verifyToken: sealers.verifyToken.open(cfg.verifyToken),
  };
  const whatsappInstalled = (all[WHATSAPP_KEY] as { installed?: boolean } | undefined)?.installed === true;
  const complete = Boolean(cfg.e164 && cfg.phoneNumberId && cfg.formId && SECRET_KEYS.every((k) => secrets[k]));
  return { cfg, secrets, whatsappInstalled, complete, on: cfg.on && complete && whatsappInstalled };
}

export async function serviceState(db: Db): Promise<ServiceState> {
  const { cfg, secrets, on } = await load(db);
  const { accessToken, appSecret, verifyToken } = secrets;
  if (!accessToken || !appSecret || !verifyToken) return { state: "unset" };
  const { phoneNumberId, formId, e164 } = cfg;
  return { state: on ? "on" : "off", phoneNumberId, formId, e164, accessToken, appSecret, verifyToken };
}

/** Safe for the admin UI: says whether each secret is saved and readable, never what it is. */
export async function serviceStatus(db: Db): Promise<{
  on: boolean;
  e164: string;
  phoneNumberId: string;
  formId: string;
  saved: Record<keyof ServiceSecrets, boolean>;
  disconnected: string | null;
}> {
  const { cfg, secrets, on } = await load(db);
  return {
    on,
    e164: cfg.e164,
    phoneNumberId: cfg.phoneNumberId,
    formId: cfg.formId,
    saved: { accessToken: !!secrets.accessToken, appSecret: !!secrets.appSecret, verifyToken: !!secrets.verifyToken },
    disconnected: cfg.disconnected,
  };
}

function seal(key: keyof ServiceSecrets, plain: string) {
  const secret = sealers[key];
  try {
    const sealed = secret.seal(plain);
    if (sealed) return sealed;
  } catch {
    // A master key of the wrong length throws: same answer as none.
  }
  throw new ValidationError(
    secret.hasKey()
      ? "INTEGRATIONS_ENCRYPTION_KEY is not a valid 32-byte base64 key, so the key cannot be stored safely"
      : "Server is missing INTEGRATIONS_ENCRYPTION_KEY, so the key cannot be stored safely",
  );
}

/** A field left out is kept. A blank secret is kept too: the form never gets the saved one back to resend. */
export async function saveService(
  db: Db,
  patch: { e164?: string; phoneNumberId?: string; formId?: string } & Partial<ServiceSecrets>,
): Promise<void> {
  const next: Partial<z.infer<typeof schema>> = {};
  if (patch.e164 !== undefined) {
    const e164 = normalizeE164(patch.e164);
    if (patch.e164.trim() && !E164_RE.test(e164)) throw new ValidationError("Enter the number with its country code, for example +1 647 244 9813");
    next.e164 = e164;
  }
  if (patch.phoneNumberId !== undefined) next.phoneNumberId = patch.phoneNumberId.trim();
  if (patch.formId !== undefined) next.formId = patch.formId.trim();
  for (const key of SECRET_KEYS) {
    const plain = patch[key]?.trim();
    if (plain) next[key] = seal(key, plain);
  }
  // Clearing a value drops the switch: filling it in again must not turn it on without a new check.
  if (next.e164 === "" || next.phoneNumberId === "" || next.formId === "") next.on = false;
  await slice(db).update(next);
}

export async function setServiceOn(db: Db, on: boolean, check: () => Promise<{ ok: true } | { ok: false; reason: string }>): Promise<void> {
  if (!on) return slice(db).update({ on: false });
  const { complete, whatsappInstalled } = await load(db);
  if (!whatsappInstalled) throw new ValidationError("WhatsApp is not installed. Add it in Settings > Integrations.");
  if (!complete) throw new ValidationError("Save the number, phone number ID, form ID, access token, app secret and verify token first");
  const result = await check();
  if (!result.ok) throw new ValidationError(result.reason);
  await slice(db).update({ on: true, disconnected: null });
}

export async function manageHref(db: Db): Promise<string | null> {
  const { cfg, on } = await load(db);
  return on ? whatsappHref(cfg.e164, MANAGE_TEXT) : null;
}

export async function markDisconnected(db: Db, reason: string): Promise<void> {
  await slice(db).update({ on: false, disconnected: reason });
}
