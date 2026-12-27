import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

type Handler = (ctx: { request: Request; params: Record<string, string> }) => unknown;
type RouteModule = { Route: { options: unknown } };

// [folder under app/api, the TanStack route, the params TanStack matched, the params the Next handler reads]
const ROUTES: [string, () => Promise<RouteModule>, Record<string, string>?, object?][] = [
  ["auth/[...all]", () => import("../routes/api/auth/$")],
  ["address/resolve", () => import("../routes/api/address/resolve")],
  ["address/suggest", () => import("../routes/api/address/suggest")],
  ["captcha", () => import("../routes/api/captcha")],
  ["analytics", () => import("../routes/api/analytics")],
  ["meta/events", () => import("../routes/api/meta/events")],
  ["files/[...key]", () => import("../routes/api/files/$"), { _splat: "menus/week/photo.png" }, { key: ["menus", "week", "photo.png"] }],
  ["files/upload", () => import("../routes/api/files/upload")],
  ["receipts/[orderId]", () => import("../routes/api/receipts/$orderId"), { orderId: "ord_1" }, { orderId: "ord_1" }],
  ["realtime", () => import("../routes/api/realtime/index")],
  ["realtime/token", () => import("../routes/api/realtime/token")],
  ["realtime/typing", () => import("../routes/api/realtime/typing")],
  ["cron/complete-plans", () => import("../routes/api/cron/complete-plans")],
  ["cron/mint-rep-coupons", () => import("../routes/api/cron/mint-rep-coupons")],
  ["cron/notifications", () => import("../routes/api/cron/notifications")],
  ["cron/optimo-events", () => import("../routes/api/cron/optimo-events")],
  ["cron/optimoroute-sync", () => import("../routes/api/cron/optimoroute-sync")],
  ["cron/public-site", () => import("../routes/api/cron/public-site")],
  ["cron/pull-completions", () => import("../routes/api/cron/pull-completions")],
  ["cron/renewal-reminders", () => import("../routes/api/cron/renewal-reminders")],
  ["cron/meal-fill", () => import("../routes/api/cron/meal-fill")],
  ["cron/review-nudge", () => import("../routes/api/cron/review-nudge")],
  ["health", () => import("../routes/api/health")],
  ["webhooks/meta/leadgen", () => import("../routes/api/webhooks/meta/leadgen")],
  ["webhooks/ses", () => import("../routes/api/webhooks/ses")],
  ["webhooks/stripe", () => import("../routes/api/webhooks/stripe")],
  ["webhooks/whatsapp", () => import("../routes/api/webhooks/whatsapp")],
  ["relay/audience", () => import("../routes/api/relay/audience")],
  ["unsubscribe", () => import("../routes/api/unsubscribe")],
  ["review-nudge/unsubscribe", () => import("../routes/api/review-nudge/unsubscribe")],
  ["integrations/clover/callback", () => import("../routes/api/integrations/clover/callback")],
  ["public/mcp", () => import("../routes/api/public/mcp")],
  ["public/v1/contact", () => import("../routes/api/public/v1/contact")],
  ["public/v1/delivery", () => import("../routes/api/public/v1/delivery/index")],
  ["public/v1/delivery/check", () => import("../routes/api/public/v1/delivery/check")],
  ["public/v1/docs", () => import("../routes/api/public/v1/docs")],
  ["public/v1/faq", () => import("../routes/api/public/v1/faq")],
  ["public/v1/health", () => import("../routes/api/public/v1/health")],
  ["public/v1/menu", () => import("../routes/api/public/v1/menu")],
  ["public/v1/openapi.json", () => import("../routes/api/public/v1/openapi[.]json")],
  ["public/v1/plans", () => import("../routes/api/public/v1/plans")],
  ["public/v1/promotions", () => import("../routes/api/public/v1/promotions")],
  ["public/v1/referral", () => import("../routes/api/public/v1/referral")],
  ["notifications/campaigns/[id]/audience", () => import("../routes/api/notifications/campaigns/$id/audience"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/complete", () => import("../routes/api/notifications/campaigns/$id/complete"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/content", () => import("../routes/api/notifications/campaigns/$id/content"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/duplicate", () => import("../routes/api/notifications/campaigns/$id/duplicate"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/refresh-results", () => import("../routes/api/notifications/campaigns/$id/refresh-results"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/retrigger", () => import("../routes/api/notifications/campaigns/$id/retrigger"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/retry-failed", () => import("../routes/api/notifications/campaigns/$id/retry-failed"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/review", () => import("../routes/api/notifications/campaigns/$id/review"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]", () => import("../routes/api/notifications/campaigns/$id/index"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/schedule", () => import("../routes/api/notifications/campaigns/$id/schedule"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/[id]/send", () => import("../routes/api/notifications/campaigns/$id/send"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/campaigns/attachments", () => import("../routes/api/notifications/campaigns/attachments")],
  ["notifications/campaigns/audience-count", () => import("../routes/api/notifications/campaigns/audience-count")],
  ["notifications/campaigns", () => import("../routes/api/notifications/campaigns/index")],
  ["notifications/contact-lists/[id]/import", () => import("../routes/api/notifications/contact-lists/$id/import"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/contact-lists/[id]/members", () => import("../routes/api/notifications/contact-lists/$id/members"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/contact-lists/[id]/resync", () => import("../routes/api/notifications/contact-lists/$id/resync"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/contact-lists/[id]", () => import("../routes/api/notifications/contact-lists/$id/index"), { id: "id_1" }, { id: "id_1" }],
  ["notifications/contact-lists/from-segment", () => import("../routes/api/notifications/contact-lists/from-segment")],
  ["notifications/contact-lists", () => import("../routes/api/notifications/contact-lists/index")],
  ["notifications", () => import("../routes/api/notifications/index")],
  ["notifications/templates/preview", () => import("../routes/api/notifications/templates/preview")],
  ["notifications/templates", () => import("../routes/api/notifications/templates/index")],
  ["notifications/templates/test", () => import("../routes/api/notifications/templates/test")],
  ["notifications/unsubscribed/export", () => import("../routes/api/notifications/unsubscribed/export")],
  ["customers/[id]/payments/export", () => import("../routes/api/customers/$id/payments/export"), { id: "id_1" }, { id: "id_1" }],
  ["customers/export", () => import("../routes/api/customers/export")],
  ["google-merchant/images", () => import("../routes/api/google-merchant/images")],
  ["google-merchant/sync", () => import("../routes/api/google-merchant/sync")],
  ["inquiries/export", () => import("../routes/api/inquiries/export")],
  ["inquiries/import", () => import("../routes/api/inquiries/import")],
  ["map/glyphs/[fontstack]/[range]", () => import("../routes/api/map/glyphs/$fontstack/$range"), { fontstack: "fontstack_1", range: "range_1" }, { fontstack: "fontstack_1", range: "range_1" }],
  ["map/sprites/[file]", () => import("../routes/api/map/sprites/$file"), { file: "file_1" }, { file: "file_1" }],
  ["map/style", () => import("../routes/api/map/style")],
  ["map/tiles/[z]/[x]/[y]", () => import("../routes/api/map/tiles/$z/$x/$y"), { z: "z_1", x: "x_1", y: "y_1" }, { z: "z_1", x: "x_1", y: "y_1" }],
  ["renewals/export", () => import("../routes/api/renewals/export")],
  ["wallet/give/export", () => import("../routes/api/wallet/give/export")],
];

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const exportedMethods = (source: string) =>
  METHODS.filter((m) => new RegExp(`export\\s+(?:(?:async\\s+)?function\\s+${m}\\b|const\\s+(?:${m}\\b|\\{[^}]*\\b${m}\\b[^}]*\\}))`).test(source));

describe("API routes on the TanStack Worker", () => {
  it.each(ROUTES)("%s hands each method of the Next route its request", async (folder, load, matched = {}, read) => {
    const methods = exportedMethods(readFileSync(`app/api/${folder}/route.ts`, "utf8"));
    expect(methods.length).toBeGreaterThan(0);
    const next = Object.fromEntries(methods.map((m) => [m, vi.fn((..._args: unknown[]) => new Response(m))]));
    vi.doMock(`@/app/api/${folder}/route`, () => next);

    const handlers = ((await load()).Route.options as { server: { handlers: Record<string, Handler> } }).server.handlers;
    expect(Object.keys(handlers).sort()).toEqual(["ANY", ...methods].sort());

    const preflight = (await handlers.ANY!({ request: new Request("http://localhost/api/x", { method: "OPTIONS" }), params: matched })) as Response;
    const allowed = [...new Set([...methods, "OPTIONS", ...(methods.includes("GET") ? ["HEAD"] : [])])].sort();
    expect(preflight.headers.get("allow")).toBe(allowed.join(", "));

    for (const method of methods) {
      const request = new Request("http://localhost/api/x", { method });
      await handlers[method]!({ request, params: matched });
      const [first, second] = next[method]!.mock.calls[0]!;
      // Typecheck refuses a route that drops a request a handler needs.
      if (first !== undefined) expect(first).toBe(request);
      if (read) await expect((second as { params: Promise<object> }).params).resolves.toEqual(read);
    }
  });
});

it("every API route answers the methods its handler leaves out", () => {
  const files = (readdirSync("src/routes/api", { recursive: true }) as string[]).filter((f) => f.endsWith(".ts"));
  expect(files.length).toBeGreaterThan(30);
  expect(files.filter((f) => !readFileSync(`src/routes/api/${f}`, "utf8").includes("ANY: otherMethods("))).toEqual([]);
});
