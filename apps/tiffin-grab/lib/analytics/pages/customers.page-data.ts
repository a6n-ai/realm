import { getCustomerStats, getSignupDaily, getSignupTrend, getSubscriptionMix, getTopCities } from "@/lib/analytics/customers.service";
import { customersWith } from "./customers-core";

export const {
  customersLayout,
  customersStats,
  customersSignups,
  customersCalendar,
  customersMix,
  customersCities,
} = customersWith({
  getCustomerStats,
  getSignupDaily,
  getSignupTrend,
  getSubscriptionMix,
  getTopCities,
});
