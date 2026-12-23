import { db } from "@/db/d1/client";
import { customerAddressesD1, customerHeaderDataD1, customerHiddenTabsD1, customerOverviewDataD1, customerProfileD1, type CustomerProfileD1 } from "@/lib/customers/customer-record.page-data.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { customerActivityD1, customerOrdersDataD1, customerPaymentCardsD1, customerPaymentTableD1, customerReferralsD1, customerWalletCardsD1, customerWalletRowsD1 } from "@/lib/customers/customer-tabs.page-data.d1";
/** Customer record page-data with the same names and arguments as the Postgres page-data files, bound to the Worker's D1 database. */
type Search = Parameters<typeof customerOrdersDataD1>[2];
export type CustomerProfile = CustomerProfileD1;
export const customerProfile = customerProfileD1;
export const customerHiddenTabs = customerHiddenTabsD1;
export const customerHeaderData = (p: CustomerProfileD1) => customerHeaderDataD1(db, p);
export const customerAddresses = async (publicId: string) => customerAddressesD1(db, publicId, await resolveRequestOrg());
export const customerOverviewData = async (p: CustomerProfileD1) => customerOverviewDataD1(db, p, await resolveRequestOrg());
export const customerActivity = (p: CustomerProfileD1) => customerActivityD1(db, p);
export const customerReferrals = (p: CustomerProfileD1) => customerReferralsD1(db, p);
export const customerOrdersData = (p: CustomerProfileD1, s: Search) => customerOrdersDataD1(db, p, s);
export const customerPaymentCards = (p: CustomerProfileD1) => customerPaymentCardsD1(db, p);
export const customerPaymentTable = (p: CustomerProfileD1, s: Search) => customerPaymentTableD1(db, p, s);
export const customerWalletCards = (p: CustomerProfileD1) => customerWalletCardsD1(db, p);
export const customerWalletRows = (p: CustomerProfileD1, s: Search) => customerWalletRowsD1(db, p, s);
