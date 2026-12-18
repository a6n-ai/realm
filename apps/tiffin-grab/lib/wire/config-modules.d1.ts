// Settings-style modules with the PG names and arguments, bound to the Worker's D1 database: integrations, payment methods, lead sources, costing.
import { db } from "@/db/d1/client";
import { currentUserId } from "@/lib/services/session-user.d1";
import * as ic from "@/lib/payments/integrations-config.d1";
import * as pc from "@/lib/payments/payment-config.d1";
import * as ls from "@/lib/inquiries/lead-sources.service.d1";
import * as pf from "@/lib/analytics/profitability-settings.d1";
import { bindDb } from "./bind-db";

export type { IntegrationsConfig, IntegrationsConfigStore } from "@/lib/payments/integrations-config.d1";
export const getIntegrationsConfig = bindDb(ic.getIntegrationsConfig);
export const installedPlugins = bindDb(ic.installedPlugins);
export const isInstalled = bindDb(ic.isInstalled);
export const whenInstalled = bindDb(ic.whenInstalled);
export const getIntegrationsConfigFresh = bindDb(ic.getIntegrationsConfigFresh);
export const setIntegrationsConfig = async (cfg: Parameters<typeof ic.setIntegrationsConfig>[1]) => ic.setIntegrationsConfig(db, cfg, await currentUserId());
export const touchStripeLastEventAt = (at: number) => ic.touchStripeLastEventAt(db, at);
export const integrationsConfigStore = ic.integrationsConfigStore(db);
export const integrationsConfigReadStore = ic.integrationsConfigReadStore(db);
export const integrationsKeyStore = (key: string) => ic.integrationsKeyStore(db, key);

export const getPaymentConfig = bindDb(pc.getPaymentConfig);
export const getPaymentConfigFresh = bindDb(pc.getPaymentConfigFresh);
export const setPaymentConfig = bindDb(pc.setPaymentConfig);
export const ensurePaymentCatalog = bindDb(pc.ensurePaymentCatalog);

export const listActiveLeadSources = bindDb(ls.listActiveLeadSources);
export const loadLeadSourceAliases = bindDb(ls.loadLeadSourceAliases);

export const getProfitabilityAssumptions = bindDb(pf.getProfitabilityAssumptions);
export const setProfitabilityAssumptions = bindDb(pf.setProfitabilityAssumptions);
