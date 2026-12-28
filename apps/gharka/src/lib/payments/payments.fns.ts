import { ValidationError } from "@foundry/commons";
import { connectStripe, disconnectStripe, StripeNotConfiguredError } from "@foundry/payments/stripe";
import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import type { Actor } from "../auth/actor";
import { depsFor } from "../deps";
import { cardNeedsApproval, setCardNeedsApproval } from "./card-approval";
import { codEnabled, setCod } from "./cod";
import { read, refusing, WRITE } from "../guarded.fns";
import { validate } from "../schemas";
import { cardApprovalSchema, codSchema, connectStripeSchema, paymentIdSchema, paymentListSchema, recordPaymentSchema, referenceSchema, refundSchema, stripeLinkSchema } from "./schemas";
import { createPaymentService } from "./service";
import { settleStripe, startPaid } from "./settle";
import { checkoutMaker, paidSession, refunder, sessionExpirer, stripeDepsFor, stripeStatus, webhookUrl } from "./stripe";

const svc = (org: string) => createPaymentService(depsFor(env).db, org);
const stripeDeps = (org: string) => stripeDepsFor(env, depsFor(env).db, org);

// Stripe's own refusals (bad key, not connected, card network errors) reach staff as a sentence, not a 500.
async function stripeCall<T>(fn: () => Promise<T>): Promise<T | { ok: false; code: "stripe"; message: string }> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ValidationError) return { ok: false, code: "stripe", message: err.message };
    if (err instanceof StripeNotConfiguredError) return { ok: false, code: "stripe", message: "Connect Stripe in Settings → Plugin marketplace first." };
    const e = err as { type?: string; message?: string };
    if (e?.type?.startsWith("Stripe")) return { ok: false, code: "stripe", message: e.message ?? "Stripe refused the request." };
    throw err;
  }
}

const may = (actor: Actor) => ({ canCreate: actor.permissions.includes("payment:create"), canRefund: actor.permissions.includes("payment:refund") });

export const paymentsFn = createServerFn({ method: "GET" })
  .validator(validate(paymentListSchema))
  .handler(({ data }) => read("payment:read", async (actor) => ({ ...(await svc(actor.organizationId).list(data)), ...may(actor) })));

export const paymentFn = createServerFn({ method: "GET" })
  .validator(validate(paymentIdSchema))
  .handler(({ data }) => read("payment:read", async (actor) => ({ payment: await svc(actor.organizationId).get(data.id), ...may(actor) })));

export const orderPaymentsFn = createServerFn({ method: "GET" })
  .validator(validate(stripeLinkSchema))
  .handler(({ data }) =>
    read("payment:read", async (actor) => ({
      money: await svc(actor.organizationId).forOrder(data.orderId),
      stripe: (await stripeStatus(await stripeDeps(actor.organizationId))).connected,
      ...may(actor),
    })),
  );

export const setReferenceFn = createServerFn({ method: "POST" })
  .validator(validate(referenceSchema))
  .handler(({ data }) => refusing(WRITE("payment:create"), (actor) => svc(actor.organizationId).setReference(data.id, data.reference, actor)));

export const recordPaymentFn = createServerFn({ method: "POST" })
  .validator(validate(recordPaymentSchema))
  .handler(({ data }) => 
    refusing(WRITE("payment:create"), async (actor) => {
      const res = await svc(actor.organizationId).record(data, actor);
      if (res.ok) await startPaid(depsFor(env).db, actor.organizationId, data.orderId, actor);
      return res;
    }),
  );

export const stripeLinkFn = createServerFn({ method: "POST" })
  .validator(validate(stripeLinkSchema))
  .handler(({ data }) =>
    refusing(WRITE("payment:create"), async (actor: Actor) => {
      const deps = await stripeDeps(actor.organizationId);
      return stripeCall(() => svc(actor.organizationId).stripeLink(data.orderId, actor, checkoutMaker(deps, `${env.PUBLIC_URL.replace(/\/$/, "")}/?paid=1`)));
    }),
  );

export const remindPaymentFn = createServerFn({ method: "POST" })
  .validator(validate(stripeLinkSchema))
  .handler(({ data }) => refusing(WRITE("payment:create"), (actor: Actor) => svc(actor.organizationId).remind(data.orderId, actor)));

export const checkPaymentFn = createServerFn({ method: "POST" })
  .validator(validate(paymentIdSchema))
  .handler(({ data }) =>
    refusing(WRITE("payment:create"), async (actor: Actor) => {
      const sessionId = await svc(actor.organizationId).openSession(data.id);
      if (!sessionId) return { ok: false as const, code: "not_found" as const };
      return stripeCall(async () => {
        const paid = await paidSession(await stripeDeps(actor.organizationId), sessionId, data.id);
        if (paid) await settleStripe(depsFor(env).db, actor.organizationId, paid);
        return { ok: true as const, paid: paid !== null };
      });
    }),
  );

export const cancelPaymentFn = createServerFn({ method: "POST" })
  .validator(validate(paymentIdSchema))
  .handler(({ data }) =>
    refusing(WRITE("payment:create"), async (actor) => {
      const deps = await stripeDeps(actor.organizationId);
      return stripeCall(() => svc(actor.organizationId).cancel(data.id, actor, sessionExpirer(deps)));
    }),
  );

export const refundPaymentFn = createServerFn({ method: "POST" })
  .validator(validate(refundSchema))
  .handler(({ data }) =>
    refusing(WRITE("payment:refund"), async (actor) => {
      const deps = await stripeDeps(actor.organizationId);
      return stripeCall(() => svc(actor.organizationId).refund(data, actor, refunder(deps)));
    }),
  );

// ---- Settings → Integrations

export const stripeSettingsFn = createServerFn({ method: "GET" }).handler(() =>
  read("payment:settings", async (actor) => ({
    ...(await stripeStatus(await stripeDeps(actor.organizationId))),
    webhookUrl: webhookUrl(env, actor.organizationId),
    cod: await codEnabled(depsFor(env).db, actor.organizationId),
    cardNeedsApproval: await cardNeedsApproval(depsFor(env).db, actor.organizationId),
  })),
);

export const setCodFn = createServerFn({ method: "POST" })
  .validator(validate(codSchema))
  .handler(({ data }) =>
    refusing(WRITE("payment:settings"), async (actor) => {
      await setCod(depsFor(env).db, actor.organizationId, data.enabled);
      return { ok: true as const };
    }),
  );

export const setCardApprovalFn = createServerFn({ method: "POST" })
  .validator(validate(cardApprovalSchema))
  .handler(({ data }) =>
    refusing(WRITE("payment:settings"), async (actor) => {
      await setCardNeedsApproval(depsFor(env).db, actor.organizationId, data.enabled);
      return { ok: true as const };
    }),
  );

export const connectStripeFn = createServerFn({ method: "POST" })
  .validator(validate(connectStripeSchema))
  .handler(({ data }) =>
    refusing(WRITE("payment:settings"), async (actor) => {
      const deps = await stripeDeps(actor.organizationId);
      return stripeCall(async () => {
        const r = await connectStripe(deps, { ...data, webhookUrl: webhookUrl(env, actor.organizationId), domains: [env.PUBLIC_URL, env.BETTER_AUTH_URL].map((u) => new URL(u).hostname) });
        return { ok: true as const, livemode: r.livemode };
      });
    }),
  );

export const disconnectStripeFn = createServerFn({ method: "POST" }).handler(() =>
  refusing(WRITE("payment:settings"), async (actor) => {
    const deps = await stripeDeps(actor.organizationId);
    return stripeCall(async () => {
      await disconnectStripe(deps);
      return { ok: true as const };
    });
  }),
);
