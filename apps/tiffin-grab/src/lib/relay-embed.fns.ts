import { AuthError } from "@foundry/commons";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { effectivePermissions, getOrgAccess } from "@/lib/auth/org-access";
import { getSession } from "@/lib/auth/session";
import { campaignBrand } from "@/lib/relay/campaign-brand";
import { campaignFilter } from "@/lib/relay/campaign-list";
import { relayRpc } from "@/lib/relay/client";
import { campaignsMode } from "@/lib/relay/embed-mode";
import { EmbedSessionError, mintEmbedSession, type EmbedErrorCode } from "@/lib/relay/embed-session";
import { cfEnv } from "@/lib/runtime/cf-env";
import { guard } from "./guarded";

export type Brand = "tiffin" | "health";

/** A refusal is a value, not a throw: a thrown error loses its class, and its message, crossing the server function boundary. */
export type MintResult = { ok: true; token: string; expiresAt: number } | { ok: false; code: EmbedErrorCode };

/** The browser gets a short-lived rs_ token limited to the caller's own notification verbs; the rk_ key stays here. */
export const mintRelayToken = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ brand: z.enum(["tiffin", "health"]) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const session = await getSession();
    if (!session?.user) throw new AuthError();
    try {
      const minted = await mintEmbedSession({
        brand: data.brand,
        notification: effectivePermissions(await getOrgAccess()).notification ?? [],
        subjectId: session.user.id,
        origin: new URL(getRequest().url).origin,
        env: cfEnv(),
      });
      return { ok: true, ...minted } satisfies MintResult;
    } catch (e) {
      if (e instanceof EmbedSessionError) return { ok: false, code: e.code } satisfies MintResult;
      throw e;
    }
  });

/** Which campaigns UI the brand in `?site=` gets, from CAMPAIGNS_ON_RELAY. */
export const loadCampaignsMode = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.object({ site: z.string().optional() }).parse(raw ?? {}))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return campaignsMode(data.site, cfEnv());
  });

/**
 * One page of the brand's Relay campaigns, read through the RELAY service binding: no token, no browser call to Relay.
 * `q` and `status` are the list's query string; a bad value is dropped, not refused.
 */
export const loadRelayCampaigns = createServerFn({ method: "GET" })
  .validator((raw: unknown) =>
    z.object({ site: z.string().optional(), q: z.string().optional(), status: z.string().optional(), cursor: z.string().optional() }).parse(raw ?? {}),
  )
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const mode = campaignsMode(data.site, cfEnv());
    if (!mode.onRelay) throw new Error("campaigns are not on Relay for this brand");
    return relayRpc(mode.brand).listCampaigns(data.cursor, campaignFilter(data));
  });

/** A campaign TiffinGrab made before the cut-over keeps its old detail page; a Relay campaign has a Relay id and never matches. */
export const isOldCampaign = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    return (await campaignBrand(data)) !== null;
  });
