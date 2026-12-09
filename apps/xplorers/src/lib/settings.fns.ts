import { createServerFn } from "@tanstack/react-start";
import { listSearch } from "@/lib/list-search";
import { generalPageData, integrationsPageData, paymentMethodPageData, paymentsShellPageData, personalizationPageData, pricingPageData } from "@/lib/settings/settings.page-data";
import { usersPageData } from "@/lib/settings/users.page-data";
import { guard, guardAdmin } from "./guarded";

const usersSearch = listSearch("role");

// Every handler below asks for the admin role first: the Next layouts of /dashboard/settings and of its payments area did, before each page.

/** The area's gate: the layout route runs it before any child loader. */
export const checkSettingsAccess = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return null;
});

export const loadSettingsGeneral = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return generalPageData();
});

export const loadSettingsPricing = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return pricingPageData();
});

export const loadSettingsPersonalization = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return personalizationPageData();
});

export const loadSettingsIntegrations = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return integrationsPageData();
});

export const loadSettingsUsers = createServerFn({ method: "GET" })
  .validator(usersSearch)
  .handler(async ({ data }) => {
    await guardAdmin();
    await guard({ user: ["list"] });
    return usersPageData(data);
  });

export const checkPaymentsSettingsAccess = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return null;
});

export const loadPaymentsSettingsShell = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return paymentsShellPageData();
});

export const loadPaymentMethod = createServerFn({ method: "GET" })
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length > 64) throw new Error("Bad request");
    return id;
  })
  .handler(async ({ data }) => {
    await guardAdmin();
    return paymentMethodPageData(data);
  });
