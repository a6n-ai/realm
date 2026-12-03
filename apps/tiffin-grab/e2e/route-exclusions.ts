/**
 * Routes with no browser smoke check, each with the reason. Everything else is registered in the area route registries or captured into
 * e2e/routes.generated.json (scripts/capture-routes.ts). The ported pages get their own parity spec when their area is ported,
 * seeding the row they need then.
 */
const NO_SEED = "needs a row the e2e seed does not create; its parity spec seeds it when the page is ported";
const TOKEN = "reached by a one-time link or token, not by navigation";
const MORE = "needs a seeded row; e2e/admin/settings-more.spec.ts creates one and opens it";
const HEALTH_HOST = "served only on health.<apex>; the SEO diff in the public-site port covers it";

export const ROUTE_EXCLUSIONS: Record<string, string> = {
  "/accept-invitation/[invitationId]": TOKEN,
  "/activate/[deploymentId]": TOKEN,
  "/me/pay/[paymentId]": `${TOKEN} (payment link)`,
  "/site/[org]/refer/[code]": TOKEN,
  "/dashboard/go/[id]": "redirect-only helper route; the redirect target is covered",
  "/dashboard/customer-groups/[id]": NO_SEED,
  "/dashboard/notifications/campaigns/[id]": NO_SEED,
  "/dashboard/inquiries/[id]": NO_SEED,
  "/dashboard/inquiries/renewals/[id]": NO_SEED,
  "/dashboard/notifications/contact-lists/[id]": NO_SEED,
  "/dashboard/organization/members/[id]": NO_SEED,
  "/dashboard/renewals/customers/[id]": NO_SEED,
  "/dashboard/settings/holidays/[id]": MORE,
  "/dashboard/settings/promotions/[id]": MORE,
  "/dashboard/tickets/[id]": NO_SEED,
  "/me/support/[id]": NO_SEED,
  "/site/[org]/health": HEALTH_HOST,
  "/site/[org]/health/faq": HEALTH_HOST,
  "/site/[org]/health/menu": HEALTH_HOST,
  "/site/[org]/health/pricing": HEALTH_HOST,
  "/site/[org]/pricing/[size]": "followed from /pricing by e2e/public/smoke.spec.ts, so no seeded key is written down",
  "/site/[org]/reviews": "answers 404 locally: no Google Places reviews are configured (caching rule 3 forbids a live call from a test)",
};
