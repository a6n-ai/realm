import { AuthError } from "@foundry/commons";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { effectivePermissions, getOrgAccess } from "@/lib/auth/org-access";
import { getSession } from "@/lib/auth/session";
import { mintEmbedSession } from "@/lib/relay/embed-session";
import { cfEnv } from "@/lib/runtime/cf-env";
import { guard } from "./guarded";

export type { Brand } from "@/lib/relay/embed-session";

/** The browser gets a short-lived rs_ token limited to the caller's own notification verbs; the rk_ key stays here. */
export const mintRelayToken = createServerFn({ method: "POST" })
  .validator((raw: unknown) => z.object({ brand: z.enum(["tiffin", "health"]) }).parse(raw))
  .handler(async ({ data }) => {
    await guard({ notification: ["read"] });
    const session = await getSession();
    if (!session?.user) throw new AuthError();
    return mintEmbedSession({
      brand: data.brand,
      notification: effectivePermissions(await getOrgAccess()).notification ?? [],
      subjectId: session.user.id,
      origin: new URL(getRequest().url).origin,
      env: cfEnv(),
    });
  });
