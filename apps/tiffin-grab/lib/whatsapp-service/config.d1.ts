// Self-service on the shared TiffinGrab number: what it needs to talk to Meta, and whether it is on.
import { sql } from "drizzle-orm";
import { z } from "zod";
import { ValidationError } from "@foundry/commons";
import { envelopeSchema, integrationSlice } from "@foundry/commons/plugin-kit";
import { sealedSecret } from "@foundry/commons/secret-box";
import { E164_RE, normalizeE164, whatsappHref } from "@foundry/whatsapp";
import { WHATSAPP_KEY } from "@foundry/whatsapp/plugin";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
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
  /** New on every write, so turning on can tell that something happened while Meta was being asked. */
  rev: z.string().default(""),
});

export type ServiceSecrets = { accessToken: string; appSecret: string; verifyToken: string };
export type ServiceState =
  | { state: "unset" }
  | ({ state: "off" | "on"; phoneNumberId: string; formId: string; e164: string } & ServiceSecrets);

export type ServiceField = "e164" | "phoneNumberId" | "formId" | keyof ServiceSecrets;

/** `errorCode` reaches the browser with the message, so the form can show it by its field. */
class FieldError extends ValidationError {
  constructor(
    readonly errorCode: ServiceField,
    message: string,
  ) {
    super(message);
  }
}

const SECRET_KEYS = ["accessToken", "appSecret", "verifyToken"] as const;
const sealers = {
  accessToken: sealedSecret("whatsappService.accessToken", integrationsMasterKey),
  appSecret: sealedSecret("whatsappService.appSecret", integrationsMasterKey),
  verifyToken: sealedSecret("whatsappService.verifyToken", integrationsMasterKey),
};

const slice = (db: Db) => integrationSlice(KEY, schema, { store: integrationsKeyStore(db, KEY) });

/**
 * Sets only the given fields (null removes one), in one statement. Never `slice.update`: that writes the whole slice from an
 * earlier read, which could put `on` back after a disconnect. `ifRev` writes only while nothing else has, and returns false.
 */
async function write(db: Db, patch: Partial<z.infer<typeof schema>>, ifRev?: string): Promise<boolean> {
  const config = sql`coalesce(${s.app.integrationsConfig}, '{}')`;
  const path = `$.${KEY}`;
  const next = JSON.stringify({ ...patch, rev: crypto.randomUUID() });
  const unchanged = ifRev === undefined ? sql`1` : sql`coalesce(json_extract(${s.app.integrationsConfig}, ${`${path}.rev`}), '') = ${ifRev}`;
  const rows = await db
    .update(s.app)
    .set({
      integrationsConfig: sql`json_set(${config}, ${path}, json_patch(coalesce(json_extract(${config}, ${path}), '{}'), ${next}))`,
      updatedAt: Date.now(),
    } as never)
    .where(sql`${s.app.id} = (select id from app order by created_at, id limit 1) and ${unchanged}`)
    .returning({ id: s.app.id });
  if (rows.length === 0 && ifRev === undefined) throw new Error("No app settings row to save WhatsApp self-service into");
  return rows.length > 0;
}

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

/**
 * A field left out is kept. A blank secret is kept too: the form never gets the saved one back to resend.
 * A real change to anything the connection check reads turns the switch off until it is checked again.
 * Returns the names of the fields that really changed, and whether that turned the switch off.
 */
export async function saveService(
  db: Db,
  patch: Partial<Record<ServiceField, string>>,
): Promise<{ changed: ServiceField[]; turnedOff: boolean }> {
  const { cfg, secrets } = await load(db);
  const next: Partial<z.infer<typeof schema>> = {};
  if (patch.e164 !== undefined) {
    const e164 = normalizeE164(patch.e164);
    if (patch.e164.trim() && !E164_RE.test(e164)) throw new FieldError("e164", "Enter the number with its country code, for example +1 647 244 9813");
    if (e164 !== cfg.e164) next.e164 = e164;
  }
  for (const key of ["phoneNumberId", "formId"] as const) {
    const value = patch[key]?.trim();
    if (value === undefined || value === cfg[key]) continue;
    // These are stored and shown unsealed, so a token pasted here must not get in. The message must not repeat the value.
    if (/\D/.test(value)) throw new FieldError(key, "This ID has digits only. Copy it again.");
    next[key] = value;
  }
  for (const key of SECRET_KEYS) {
    const plain = patch[key]?.trim();
    if (!plain) continue;
    // A pasted line break or zero-width space would fail every request. The message must not repeat the value.
    if (/[\s\p{C}]/u.test(plain)) throw new FieldError(key, "The token or secret has spaces or hidden characters in it. Copy it again.");
    if (plain !== secrets[key]) next[key] = seal(key, plain);
  }
  const changed = Object.keys(next) as ServiceField[];
  if (changed.length === 0) return { changed, turnedOff: false };
  // The app secret and verify token stay out: the check cannot test them.
  if ([next.e164, next.phoneNumberId, next.formId, next.accessToken].some((v) => v !== undefined)) next.on = false;
  await write(db, next);
  return { changed, turnedOff: cfg.on && next.on === false };
}

/** Returns whether the switch really changed. */
export async function setServiceOn(db: Db, on: boolean, check: () => Promise<{ ok: true } | { ok: false; reason: string }>): Promise<boolean> {
  const { cfg, complete, whatsappInstalled } = await load(db);
  if (!on) {
    // Written even when already off: the new `rev` stops a turn-on whose check is still running.
    await write(db, { on: false });
    return cfg.on;
  }
  if (!whatsappInstalled) throw new ValidationError("WhatsApp is not installed. Add it in Settings > Integrations.");
  if (!complete) throw new ValidationError("Save the number, phone number ID, form ID, access token, app secret and verify token first");
  const result = await check();
  if (!result.ok) throw new ValidationError(result.reason);
  // The check takes seconds: only what was checked goes live, and a disconnect that arrived meanwhile stands.
  if (!(await write(db, { on: true, disconnected: null }, cfg.rev))) {
    throw new ValidationError("The settings changed or WhatsApp disconnected while checking. Review them and try again.");
  }
  return !cfg.on;
}

export async function manageHref(db: Db): Promise<string | null> {
  const { cfg, on } = await load(db);
  return on ? whatsappHref(cfg.e164, MANAGE_TEXT) : null;
}

export async function markDisconnected(db: Db, reason: string): Promise<void> {
  await write(db, { on: false, disconnected: reason });
}
