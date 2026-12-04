import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { faqPageData } from "@/lib/landing/faq.page-data";
import { publicShellData, type PublicSite } from "@/lib/landing/public-shell.page-data";
import { planTypeForHost } from "@/lib/routing/apex";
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
