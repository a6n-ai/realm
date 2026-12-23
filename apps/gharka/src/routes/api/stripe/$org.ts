import { getStripe, getWebhookSecret, markStripeEvent, parseStripeEvent, StripeNotConfiguredError } from "@foundry/payments/stripe";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getDb } from "../../../db/client";
import { createPaymentService } from "../../../lib/payments/service";
import { stripeDepsFor } from "../../../lib/payments/stripe";

// One endpoint per kitchen: connecting Stripe registers this URL with that kitchen's account.
// The signature, checked with that kitchen's sealed signing secret, is the only credential.
export const Route = createFileRoute("/api/stripe/$org")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const signature = request.headers.get("stripe-signature");
        if (!signature) return new Response("missing signature", { status: 400 });
        const db = getDb(env);
        const deps = await stripeDepsFor(env, db, params.org);
        let parsed;
        try {
          const { stripe } = await getStripe(deps);
          parsed = await parseStripeEvent(stripe, await request.text(), signature, await getWebhookSecret(deps));
        } catch (err) {
          if (err instanceof StripeNotConfiguredError) return new Response("not connected", { status: 404 });
          return new Response("bad signature", { status: 400 });
        }
        await createPaymentService(db, params.org).applyStripe(parsed.normalized);
        await markStripeEvent(deps, Date.now());
        return new Response("ok");
      },
    },
  },
});
