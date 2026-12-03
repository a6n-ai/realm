import { NotFoundError, zonedDateIso } from "@foundry/commons";
import { resolveStatuses } from "@foundry/crm/server";
import { getGoogleReviewsConfig } from "@foundry/google-reviews";
import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { resolveSessionVisibleOrgIds } from "@/lib/auth/visible-orgs";
import { parseSite } from "@/lib/brand";
import { couponsService } from "@/lib/coupons/coupons.service";
import { requestNow } from "@/lib/dates/request-now";
import { getHolidayDetail, listDeclarableOrganizations, listHolidays, listNeedsPlacing } from "@/lib/deliveries/holidays.service";
import { promoCardHtml } from "@/lib/landing/promo-card-html";
import { couponHeadline } from "@/lib/landing/promos";
import { cachedReviewsSummary, reviewsAccess } from "@/lib/landing/reviews";
import { integrationsConfigStore } from "@/lib/payments/integrations-config";
import { siteConfigStore } from "@/lib/payments/site-config-store";
import { PLUGINS } from "@/lib/plugins.server";
import { promotionStatus } from "@/lib/promotions/live";
import { promotionsService, type Promotion } from "@/lib/promotions/promotions.service";
import { forSite } from "@/lib/services/google-analytics/config";
import { getAppSettings } from "@/lib/settings";
import { guard } from "./guarded";

// Loaders of the remaining plain settings pages: the same permission and reads as each Next page, returning only what it shows.
const site = (raw: unknown) => parseSite(typeof raw === "string" ? raw : undefined);

export const loadSettingsDirectory = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] });
  const statuses = await resolveStatuses(PLUGINS);
  return Object.entries(statuses).filter(([, s]) => s.installed).map(([id]) => id);
});

export const loadPublicWebsite = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    return data;
  });

export const loadHolidays = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ settings: ["read"] }); // the settings layout\'s check
  await guard({ holiday: ["read"] });
  const visible = await resolveSessionVisibleOrgIds(await getSession());
  const [{ timezone }, rows, waiting, organizations] = await Promise.all([getAppSettings(), listHolidays(visible), listNeedsPlacing(visible), listDeclarableOrganizations(visible)]);
  const waitingBy = new Map<string, number>();
  for (const w of waiting) waitingBy.set(w.holidayPublicId, (waitingBy.get(w.holidayPublicId) ?? 0) + 1);
  return { today: zonedDateIso(requestNow(), timezone), organizations, waiting, rows: rows.map((r) => ({ ...r, needsPlacing: waitingBy.get(r.publicId) ?? 0 })) };
});

export const loadHoliday = createServerFn({ method: "GET" })
  .validator((raw: unknown) => String(raw))
  .handler(async ({ data: id }) => {
    await guard({ settings: ["read"] }); // the settings layout\'s check
    await guard({ holiday: ["read"] });
    const visible = await resolveSessionVisibleOrgIds(await getSession());
    const [{ timezone }, waiting] = await Promise.all([getAppSettings(), listNeedsPlacing(visible)]);
    let detail;
    try {
      detail = await getHolidayDetail(id, visible);
    } catch (e) {
      if (e instanceof NotFoundError) notFound();
      throw e;
    }
    return { ...detail, timezone, today: zonedDateIso(requestNow(), timezone), mine: waiting.filter((w) => w.holidayPublicId === detail.holiday.publicId) };
  });

export const loadPromotions = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const [{ timezone }, rows] = await Promise.all([getAppSettings(), promotionsService.listAll(data)]);
    const now = requestNow();
    return {
      site: data,
      timezone,
      rows: rows.map((p) => ({ publicId: p.publicId, title: p.title, active: p.active, placements: p.placements, startsAt: p.startsAt, endsAt: p.endsAt, status: promotionStatus(p, now) })),
    };
  });

export const loadPromotion = createServerFn({ method: "GET" })
  .validator((raw: unknown) => raw as { id: string; site?: string })
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const siteParam = parseSite(data.site);
    let promotion: Promotion | null = null;
    if (data.id !== "new") {
      try {
        promotion = await promotionsService.read(data.id);
      } catch (e) {
        if (e instanceof NotFoundError) notFound();
        throw e;
      }
    }
    const [{ timezone, currency }, available] = await Promise.all([getAppSettings(), couponsService.listAvailable().catch(() => [])]);
    const coupons = available.map((c) => ({ code: c.code, name: c.name, badge: couponHeadline(c, currency) }));
    // A linked code that has since expired is still shown so saving does not silently unlink it.
    if (promotion?.couponCode && !coupons.some((c) => c.code === promotion.couponCode)) coupons.unshift({ code: promotion.couponCode, name: "no longer listed", badge: "" });
    return {
      title: promotion ? promotion.title : "New promotion",
      site: parseSite(promotion?.site ?? siteParam),
      timezone,
      coupons,
      initial: promotion && {
        publicId: promotion.publicId,
        title: promotion.title,
        blurb: promotion.blurb ?? "",
        badge: promotion.badge ?? "",
        body: promotion.body ?? promotion.html ?? "",
        html: promotion.html ?? "",
        imageUrl: promotion.imageUrl ?? "",
        couponCode: promotion.couponCode ?? "",
        ctaLabel: promotion.ctaLabel,
        ctaHref: promotion.ctaHref ?? "",
        // No saved HTML: open the editor on the card as the landing page draws it today.
        starterHtml: promotion.html ? "" : promoCardHtml({ badge: promotion.badge || coupons.find((c) => c.code === promotion.couponCode)?.badge || null, title: promotion.title, blurb: promotion.blurb }),
        placements: promotion.placements,
        startsAt: promotion.startsAt,
        endsAt: promotion.endsAt,
        active: promotion.active,
        priority: promotion.priority,
      },
    };
  });

export const loadGoogleAnalytics = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const s = await forSite(data).status();
    return { site: data, measurementId: s.measurementId, envMeasurementId: s.envMeasurementId, hasSecret: s.hasSecret, secretReadable: s.secretReadable, hasEncryptionKey: s.hasEncryptionKey };
  });

export const loadGoogleReviews = createServerFn({ method: "GET" })
  .validator(site)
  .handler(async ({ data }) => {
    await guard({ settings: ["read"] });
    const cfg = await getGoogleReviewsConfig(siteConfigStore(integrationsConfigStore, data));
    const hasAccess = await reviewsAccess();
    const placeId = cfg.placeId ?? "";
    // Capped by the lease in lib/landing/reviews, as on the Next page.
    const summary = placeId && hasAccess ? await cachedReviewsSummary(placeId) : null;
    return { site: data, hasAccess, placeId, summary };
  });
