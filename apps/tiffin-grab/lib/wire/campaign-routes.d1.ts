// The in-app campaign and contact-list API as the routes call it: the PG engine's names, with the global db and the segment resolver bound once.
import { db } from "@/db/d1/client";
import { footerConfigured as footerConfiguredD1 } from "@/lib/notifications/campaign-config.d1";
import { campaignDepsD1 } from "@/lib/notifications/deps.d1";
import * as c from "@/lib/notifications/engine/campaign-routes.d1";
import * as l from "@/lib/notifications/engine/contact-list-routes.d1";
import { assertCampaignOldEngineOpen as gateD1 } from "@/lib/relay/old-engine-gate.d1";

const deps = () => campaignDepsD1(db) as never;
type Rest<F> = F extends (db: never, ...r: infer R) => unknown ? R : never;
type RestDeps<F> = F extends (db: never, deps: never, ...r: infer R) => unknown ? R : never;

export const listCampaigns = () => c.listCampaigns(db);
export const createCampaign = (...a: Rest<typeof c.createCampaign>) => c.createCampaign(db, ...a);
export const setCampaignContent = (...a: Rest<typeof c.setCampaignContent>) => c.setCampaignContent(db, ...a);
export const updateCampaignAudience = (...a: Rest<typeof c.updateCampaignAudience>) => c.updateCampaignAudience(db, ...a);
export const renameCampaign = (...a: Rest<typeof c.renameCampaign>) => c.renameCampaign(db, ...a);
export const setCampaignBrand = (...a: Rest<typeof c.setCampaignBrand>) => c.setCampaignBrand(db, ...a);
export const reviewCampaign = (...a: RestDeps<typeof c.reviewCampaign>) => c.reviewCampaign(db, deps(), ...a);
export const scheduleCampaign = (...a: RestDeps<typeof c.scheduleCampaign>) => c.scheduleCampaign(db, deps(), ...a);
export const sendCampaign = (...a: RestDeps<typeof c.sendCampaign>) => c.sendCampaign(db, deps(), ...a);
export const getAudienceCount = (...a: RestDeps<typeof c.getAudienceCount>) => c.getAudienceCount(db, deps(), ...a);
export const duplicateCampaign = (...a: Rest<typeof c.duplicateCampaign>) => c.duplicateCampaign(db, ...a);
export const deleteCampaign = (...a: Rest<typeof c.deleteCampaign>) => c.deleteCampaign(db, ...a);
export const completeCampaign = (...a: Rest<typeof c.completeCampaign>) => c.completeCampaign(db, ...a);
export const retriggerCampaign = (...a: RestDeps<typeof c.retriggerCampaign>) => c.retriggerCampaign(db, deps(), ...a);
export const retryFailedCampaign = (...a: Rest<typeof c.retryFailedCampaign>) => c.retryFailedCampaign(db, ...a);

export const getContactListMember = (...a: Rest<typeof l.getContactListMember>) => l.getContactListMember(db, ...a);
export const listContactLists = () => l.listContactLists(db);
export const createContactList = (...a: Rest<typeof l.createContactList>) => l.createContactList(db, ...a);
export const createContactListFromSegment = (...a: RestDeps<typeof l.createContactListFromSegment>) => l.createContactListFromSegment(db, deps(), ...a);
export const resyncContactList = (...a: RestDeps<typeof l.resyncContactList>) => l.resyncContactList(db, deps(), ...a);
export const addContactListMembers = (...a: Rest<typeof l.addContactListMembers>) => l.addContactListMembers(db, ...a);
export const importContactListMembers = (...a: Rest<typeof l.importContactListMembers>) => l.importContactListMembers(db, ...a);
export const deleteContactList = (...a: Rest<typeof l.deleteContactList>) => l.deleteContactList(db, ...a);

export const assertCampaignOldEngineOpen = (id: string) => gateD1(db, id);
export const footerConfigured = () => footerConfiguredD1(db);
