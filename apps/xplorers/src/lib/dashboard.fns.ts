import { createServerFn } from "@tanstack/react-start";
import { dashboardAccountPageData } from "@/lib/dashboard/account.page-data";
import { dashboardHomePageData } from "@/lib/dashboard/home.page-data";
import { staffSession } from "./guarded";

export const loadDashboardHome = createServerFn({ method: "GET" }).handler(async () => {
  const { session } = await staffSession();
  return dashboardHomePageData(session.user.role);
});

export const loadDashboardAccount = createServerFn({ method: "GET" }).handler(async () => {
  const { session, user } = await staffSession();
  return dashboardAccountPageData({ publicId: session.user.id, name: user.name, email: session.user.email, role: session.user.role });
});
