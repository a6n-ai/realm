import { isEmailValue, type EmailValue } from "@foundry/editor/protocol";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { relayFailure } from "@/lib/relay/campaign-errors";
import { relayRpc } from "@/lib/relay/client";
import { campaignsMode } from "@/lib/relay/embed-mode";
import { cfEnv } from "@/lib/runtime/cf-env";
import { guard, staffSession } from "./guarded";

// The email editor's own calls. Relay checks the content and that the campaign belongs to the brand's app.

const target = z.object({ site: z.string().optional(), id: z.string().min(1) });
// Relay reads the content in full and refuses what it does not know; this only refuses what is not an email at all.
const email = z.custom<EmailValue>(isEmailValue);

/** A refusal is a value: a thrown error loses its message crossing the server function boundary. */
const refused = (e: unknown) => ({ ok: false as const, message: relayFailure(e) });

function brandRelay(site: string | undefined) {
  const mode = campaignsMode(site, cfEnv());
  if (!mode.onRelay) throw new Error("not found");
  return relayRpc(mode.brand);
}

export const saveRelayDesign = createServerFn({ method: "POST" })
  .validator((raw: unknown) => target.extend({ rev: z.number().int().min(0), value: email, keep: z.literal("conversion").optional() }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["write"] });
    const { site, id, ...input } = data;
    try {
      return { ok: true as const, rev: (await brandRelay(site).saveCampaignDraft(id, input)).rev };
    } catch (e) {
      return refused(e);
    }
  });

/** The saved email as Relay will send it, and what is wrong with it. */
export const reviewRelayDesign = createServerFn({ method: "GET" })
  .validator((raw: unknown) => target.parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    try {
      const relay = brandRelay(data.site);
      const [campaign, { checks }] = await Promise.all([relay.getCampaign(data.id), relay.checkCampaign(data.id)]);
      return { ok: true as const, html: campaign.html, checks: checks.map(({ id, text, blocking }) => ({ id, text, blocking })) };
    } catch (e) {
      return refused(e);
    }
  });

export const undoRelayDesign = createServerFn({ method: "POST" })
  .validator((raw: unknown) => target.extend({ rev: z.number().int().min(0) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["write"] });
    try {
      const { rev, value } = await brandRelay(data.site).undoCampaignConversion(data.id, data.rev);
      return { ok: true as const, rev, value };
    } catch (e) {
      return refused(e);
    }
  });

/** Goes only to the person who is signed in: the address comes from their account, never from the browser. */
export const testRelayCampaign = createServerFn({ method: "POST" })
  .validator((raw: unknown) => target.parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["write"] });
    const { user } = await staffSession();
    if (!user.email) return { ok: false as const, message: "Add an email address to your account first." };
    try {
      const { status } = await brandRelay(data.site).testCampaign(data.id, user.email);
      if (status === "failed" || status === "suppressed") return { ok: false as const, message: "The test could not be sent to your email." };
      return { ok: true as const };
    } catch (e) {
      return refused(e);
    }
  });

export const openRelayTemplate = createServerFn({ method: "GET" })
  .validator((raw: unknown) => target.parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    try {
      return { ok: true as const, value: await brandRelay(data.site).templateEmail(data.id) };
    } catch (e) {
      return refused(e);
    }
  });

const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export const uploadRelayImage = createServerFn({ method: "POST" })
  .validator((raw: unknown) => {
    const file = raw instanceof FormData ? raw.get("file") : null;
    if (!(raw instanceof FormData) || !(file instanceof File)) throw new Error("no file");
    const site = raw.get("site");
    return { file, site: typeof site === "string" ? site : undefined };
  })
  .handler(async ({ data }) => {
    await guard({ notification: ["write"] });
    try {
      // Relay refuses it too; this keeps a large file from crossing to it first.
      if (data.file.size > IMAGE_MAX_BYTES) throw new Error("image too large");
      return { ok: true as const, url: (await brandRelay(data.site).uploadImage(await data.file.arrayBuffer())).url };
    } catch (e) {
      return refused(e);
    }
  });
