import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supportHoursText } from "@/components/marketing/support-hours-line";
import { aboutPageData } from "@/lib/landing/about.page-data";
import { contactPageData } from "@/lib/landing/contact.page-data";
import { deliveryPolicyPageData } from "@/lib/landing/delivery-policy.page-data";
import { deliverySectionData } from "@/lib/landing/delivery-section.page-data";
import { faqPageData } from "@/lib/landing/faq.page-data";
import { homeBusinessLd, homePageData, homePageText } from "@/lib/landing/home.page-data";
import { locationsPageData } from "@/lib/landing/locations.page-data";
import { menuPageData } from "@/lib/landing/menu-page.page-data";
import { publicShellData, type PublicSite } from "@/lib/landing/public-shell.page-data";
import { referPageText } from "@/lib/landing/refer-meta";
import { friendPageData, referPageData } from "@/lib/landing/refer.page-data";
import { summaryOrNull } from "@/lib/landing/reviews";
import { reviewsPageData } from "@/lib/landing/reviews.page-data";
import { planTypeForHost, publicOrigin } from "@/lib/routing/apex";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { publicAccess } from "./guarded";

// Which site and which franchise come from the request itself (the Host, and the header only the front door sets),
// never from input: a visitor cannot ask one host for the other's page.
const requestSite = (): PublicSite => {
  const request = getRequest();
  return planTypeForHost(request.headers.get("host") ?? new URL(request.url).host) === "healthy" ? "health" : "tiffin";
};

export const loadSiteShell = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("the public site's header and footer");
  return publicShellData(requestSite());
});

export const loadFaqPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  return faqPageData(requestSite(), await resolveRequestOrg());
});

// HealthGrab's own home and menu are not ported yet: on health. these two are no page rather than TiffinGrab's.
export const loadHomePage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  if (requestSite() !== "tiffin") return null;
  const orgId = await resolveRequestOrg();
  const [page, text, businessLd, summary, delivery] = await Promise.all([homePageData(orgId), homePageText(), homeBusinessLd(), summaryOrNull("tiffingrab"), deliverySectionData(orgId)]);
  return { page, text, businessLd, summary, delivery, origin: publicOrigin() };
});

export const loadMenuPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  if (requestSite() !== "tiffin") return null;
  return { page: await menuPageData(await resolveRequestOrg()), origin: publicOrigin() };
});

export const loadAboutPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  return aboutPageData();
});

export const loadContactPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  const [page, hours] = await Promise.all([contactPageData(), supportHoursText()]);
  return { page, hours, origin: publicOrigin() };
});

/** The policy pages: their text is in the build, the support hours are the dashboard's. */
export const loadPolicyPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  return { hours: await supportHoursText(), origin: publicOrigin() };
});

export const loadDeliveryPolicyPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  const [page, hours] = await Promise.all([deliveryPolicyPageData(), supportHoursText()]);
  return { page, hours, origin: publicOrigin() };
});

export const loadLocationsPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  const orgId = await resolveRequestOrg();
  const [page, delivery, summary] = await Promise.all([locationsPageData(orgId), deliverySectionData(orgId), summaryOrNull("tiffingrab")]);
  return { page, delivery, summary, origin: publicOrigin() };
});

export const loadReviewsPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  const page = await reviewsPageData();
  return page ? { page, origin: publicOrigin() } : null;
});

export const loadReferPage = createServerFn({ method: "GET" }).handler(async () => {
  publicAccess("a public page");
  const page = await referPageData(await resolveRequestOrg());
  return { page, text: referPageText(page.offer), origin: publicOrigin() };
});

export const loadFriendPage = createServerFn({ method: "GET" })
  .validator((code: unknown) => String(code).slice(0, 64))
  .handler(async ({ data }) => {
    publicAccess("a shared referral link");
    return { page: await friendPageData(data), origin: publicOrigin() };
  });
