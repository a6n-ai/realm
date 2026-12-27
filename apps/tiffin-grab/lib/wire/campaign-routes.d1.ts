// The in-app campaign and contact-list API as the routes call it: the PG engine's names, with the global db and the segment resolver bound once.
import { db } from "@/db/d1/client";
import { footerConfigured as footerConfiguredD1 } from "@/lib/notifications/campaign-config.d1";
import { campaignDepsD1 } from "@/lib/notifications/deps.d1";
import * as c from "@/lib/notifications/engine/campaign-routes.d1";
import { relayRpc } from "@/lib/relay/client";
import * as l from "@/lib/relay/lists.d1";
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

// Contact lists live in Relay; these keep the names the routes and actions already use.
type RestRelay<F> = F extends (db: never, relay: never, ...r: infer R) => unknown ? R : never;
type RestRelayDeps<F> = F extends (db: never, relay: never, deps: never, ...r: infer R) => unknown ? R : never;
export const getContactListMember = (listId: string, memberId: string, contact: string) => l.getContactListMember(relayRpc(), listId, memberId, contact);
export const listContactLists = () => l.refusable(() => l.listContactLists(db, relayRpc()));
export const createContactList = (...a: RestRelay<typeof l.createContactList>) => l.refusable(() => l.createContactList(db, relayRpc(), ...a));
export const createContactListFromSegment = (...a: RestRelayDeps<typeof l.createContactListFromSegment>) => l.refusable(() => l.createContactListFromSegment(db, relayRpc(), deps(), ...a));
export const resyncContactList = (...a: RestRelayDeps<typeof l.resyncContactList>) => l.refusable(() => l.resyncContactList(db, relayRpc(), deps(), ...a));
export const addContactListMembers = (...a: RestRelay<typeof l.addContactListMembers>) => l.refusable(() => l.addContactListMembers(db, relayRpc(), ...a));
export const importContactListMembers = (...a: RestRelay<typeof l.importContactListMembers>) => l.refusable(() => l.importContactListMembers(db, relayRpc(), ...a));
export const deleteContactList = (...a: RestRelay<typeof l.deleteContactList>) => l.refusable(() => l.deleteContactList(db, relayRpc(), ...a));

export const assertCampaignOldEngineOpen = (id: string) => gateD1(db, id);
export const footerConfigured = () => footerConfiguredD1(db);
