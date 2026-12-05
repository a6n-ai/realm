import { readFileSync } from "node:fs";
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
  ["cron/review-nudge", () => import("../routes/api/cron/review-nudge")],
  ["health", () => import("../routes/api/health")],
  ["webhooks/meta/leadgen", () => import("../routes/api/webhooks/meta/leadgen")],
  ["webhooks/ses", () => import("../routes/api/webhooks/ses")],
  ["relay/audience", () => import("../routes/api/relay/audience")],
  ["unsubscribe", () => import("../routes/api/unsubscribe")],
  ["review-nudge/unsubscribe", () => import("../routes/api/review-nudge/unsubscribe")],
  ["integrations/clover/callback", () => import("../routes/api/integrations/clover/callback")],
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
    expect(Object.keys(handlers).sort()).toEqual([...methods].sort());

    for (const method of methods) {
      const request = new Request("http://localhost/api/x", { method });
      await handlers[method]!({ request, params: matched });
      const [first, second] = next[method]!.mock.calls[0]!;
      // These two handlers take no argument.
      if (folder !== "captcha" && folder !== "health") expect(first).toBe(request);
      if (read) await expect((second as { params: Promise<object> }).params).resolves.toEqual(read);
    }
  });
});
