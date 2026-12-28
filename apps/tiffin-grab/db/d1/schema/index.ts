import { buildTables } from "@foundry/database/factory";
import { appDef } from "./app";
import { auditLogDef } from "./audit";
import { usersDef } from "./auth";
import { sessionDef } from "./auth";
import { accountDef } from "./auth";
import { verificationDef } from "./auth";
import { foodCategoriesDef } from "./catalog";
import { plansDef } from "./catalog";
import { dishesDef } from "./catalog";
import { mealStylesDef } from "./catalog";
import { mealSizesDef } from "./catalog";
import { mealSizeItemsDef } from "./catalog";
import { addonsDef } from "./catalog";
import { deliveryFrequenciesDef } from "./catalog";
import { durationPackagesDef } from "./catalog";
import { categoryCostRatesDef } from "./category-cost-rates";
import { deliveryCategorySwapsDef } from "./category-swaps";
import { couponsDef } from "./coupons";
import { couponRedemptionsDef } from "./coupons";
import { ledgerEntriesDef } from "./coupons";
import { cronRunsDef } from "./cron-runs";
import { customerGroupsDef } from "./customer-groups";
import { customerGroupMembersDef } from "./customer-groups";
import { customerGroupActionsDef, relayListsDef } from "./customer-groups";
import { cutoffChangesDef } from "./cutoff-changes";
import { deliveriesDef } from "./deliveries";
import { deliveryDishPicksDef } from "./delivery-dish-picks";
import { deliveryExtraTiffinsDef } from "./delivery-extra-tiffins";
import { deliveryMovesDef } from "./delivery-moves";
import { publicFaqsDef } from "./faqs";
import { holidaysDef } from "./holidays";
import { inquiriesDef } from "./inquiries";
import { inquiryActivitiesDef } from "./inquiries";
import { leadCountersDef } from "./lead-counters";
import { leadSourcesDef } from "./lead-sources";
import { leadSubsourcesDef } from "./lead-sources";
import { listFilterUsageDef } from "./list-filter-usage";
import { mealRulesDef } from "./meal-rules";
import { mealRuleConditionsDef } from "./meal-rules";
import { dishCategoriesDef } from "./menu";
import { categorySwapPairsDef } from "./menu";
import { categoryPlansDef } from "./menu";
import { menuWeeksDef } from "./menu";
import { menuItemsDef } from "./menu";
import { mealSelectionsDef } from "./menu";
import { customMealPricingDef } from "./menu";
import { menuSideDefaultsDef } from "./menu";
import { menuDaySidesDef } from "./menu";
import {
  campaignDef,
  campaignContentDef,
  contactListDef,
  contactListMemberDef,
  notificationsDef,
  notificationOutboxDef,
  notificationPrefsDef,
  notificationTemplateDef,
  messageSuppressionDef,
  phoneVerificationDef,
} from "./notifications";
import { ordersDef } from "./orders";
import { paymentsDef } from "./orders";
import { orderAddonsDef } from "./orders";
import { orderActivitiesDef } from "./orders";
import { organizationDef } from "./organizations";
import { memberDef } from "./organizations";
import { invitationDef } from "./organizations";
import { organizationRoleDef } from "./organizations";
import { ownerPoolDef } from "./owner-pool";
import { promotionsDef } from "./promotions";
import { referralsDef } from "./referrals";
import { relayBlockQueueDef } from "./relay-block-queue";
import { relayOutboxDef } from "./relay-outbox";
import { runtimeLeasesDef } from "./runtime";
import { otpThrottleDef } from "./runtime";
import { paymentEffectsDef } from "./runtime";
import { rateLimitDef } from "./runtime";
import { sectionSeenDef } from "./section-seen";
import { stripeEventsDef } from "./stripe-events";
import { subscriptionPausesDef } from "./subscription-pauses";
import { ticketsDef } from "./tickets";
import { ticketMessagesDef } from "./tickets";
import { trialSettingsDef } from "./trial-settings";
import { whatsappSessionsDef, whatsappLinksDef, whatsappCodesDef, whatsappMessagesDef } from "./whatsapp";
import { deliveryZonesDef, deliveryTypesDef, deliveryZoneTypesDef, deliveryChargeConfigsDef, deliveryStrategyGroupsDef, deliveryStrategyConnectionsDef, deliveryStrategiesDef, addressTagsDef, customerAddressesDef, walletLedgerDef, eventPayoutDef, coinRateDef, fileSystemDef, filesAccessPathDef, filesSecuredAccessKeyDef, discountsDef, shortLinksDef, reviewNudgesDef } from "./shared";

/** Every table definition by key: the data import reads columns, ids and references from here. */
export const tableDefs = { app: appDef, auditLog: auditLogDef, users: usersDef, session: sessionDef, account: accountDef, verification: verificationDef, foodCategories: foodCategoriesDef, plans: plansDef, dishes: dishesDef, mealStyles: mealStylesDef, mealSizes: mealSizesDef, mealSizeItems: mealSizeItemsDef, addons: addonsDef, deliveryFrequencies: deliveryFrequenciesDef, durationPackages: durationPackagesDef, categoryCostRates: categoryCostRatesDef, deliveryCategorySwaps: deliveryCategorySwapsDef, coupons: couponsDef, couponRedemptions: couponRedemptionsDef, ledgerEntries: ledgerEntriesDef, cronRuns: cronRunsDef, customerGroups: customerGroupsDef, customerGroupMembers: customerGroupMembersDef, customerGroupActions: customerGroupActionsDef, cutoffChanges: cutoffChangesDef, deliveries: deliveriesDef, deliveryDishPicks: deliveryDishPicksDef, deliveryExtraTiffins: deliveryExtraTiffinsDef, deliveryMoves: deliveryMovesDef, publicFaqs: publicFaqsDef, holidays: holidaysDef, inquiries: inquiriesDef, inquiryActivities: inquiryActivitiesDef, leadCounters: leadCountersDef, leadSources: leadSourcesDef, leadSubsources: leadSubsourcesDef, listFilterUsage: listFilterUsageDef, mealRules: mealRulesDef, mealRuleConditions: mealRuleConditionsDef, dishCategories: dishCategoriesDef, categorySwapPairs: categorySwapPairsDef, categoryPlans: categoryPlansDef, menuWeeks: menuWeeksDef, menuItems: menuItemsDef, mealSelections: mealSelectionsDef, customMealPricing: customMealPricingDef, menuSideDefaults: menuSideDefaultsDef, menuDaySides: menuDaySidesDef, notifications: notificationsDef, notificationOutbox: notificationOutboxDef, notificationPrefs: notificationPrefsDef, notificationTemplate: notificationTemplateDef, messageSuppression: messageSuppressionDef, phoneVerification: phoneVerificationDef, campaign: campaignDef, campaignContent: campaignContentDef, contactList: contactListDef, contactListMember: contactListMemberDef, orders: ordersDef, payments: paymentsDef, orderAddons: orderAddonsDef, orderActivities: orderActivitiesDef, organization: organizationDef, member: memberDef, invitation: invitationDef, organizationRole: organizationRoleDef, ownerPool: ownerPoolDef, promotions: promotionsDef, referrals: referralsDef, relayBlockQueue: relayBlockQueueDef, relayOutbox: relayOutboxDef, runtimeLeases: runtimeLeasesDef, otpThrottle: otpThrottleDef, paymentEffects: paymentEffectsDef, rateLimit: rateLimitDef, sectionSeen: sectionSeenDef, stripeEvents: stripeEventsDef, subscriptionPauses: subscriptionPausesDef, tickets: ticketsDef, ticketMessages: ticketMessagesDef, trialSettings: trialSettingsDef, deliveryZones: deliveryZonesDef, deliveryTypes: deliveryTypesDef, deliveryZoneTypes: deliveryZoneTypesDef, deliveryChargeConfigs: deliveryChargeConfigsDef, deliveryStrategyGroups: deliveryStrategyGroupsDef, deliveryStrategyConnections: deliveryStrategyConnectionsDef, deliveryStrategies: deliveryStrategiesDef, addressTags: addressTagsDef, customerAddresses: customerAddressesDef, walletLedger: walletLedgerDef, eventPayout: eventPayoutDef, coinRate: coinRateDef, fileSystem: fileSystemDef, filesAccessPath: filesAccessPathDef, filesSecuredAccessKey: filesSecuredAccessKeyDef, discounts: discountsDef, shortLinks: shortLinksDef, reviewNudges: reviewNudgesDef, relayLists: relayListsDef, whatsappSessions: whatsappSessionsDef, whatsappLinks: whatsappLinksDef, whatsappCodes: whatsappCodesDef, whatsappMessages: whatsappMessagesDef };

// drizzle-kit only sees top-level exports, so this stays one destructured call.
export const {
  app,
  auditLog,
  users,
  session,
  account,
  verification,
  foodCategories,
  plans,
  dishes,
  mealStyles,
  mealSizes,
  mealSizeItems,
  addons,
  deliveryFrequencies,
  durationPackages,
  categoryCostRates,
  deliveryCategorySwaps,
  coupons,
  couponRedemptions,
  ledgerEntries,
  cronRuns,
  relayLists,
  customerGroups,
  customerGroupMembers,
  customerGroupActions,
  cutoffChanges,
  deliveries,
  deliveryDishPicks,
  deliveryExtraTiffins,
  deliveryMoves,
  publicFaqs,
  holidays,
  inquiries,
  inquiryActivities,
  leadCounters,
  leadSources,
  leadSubsources,
  listFilterUsage,
  mealRules,
  mealRuleConditions,
  dishCategories,
  categorySwapPairs,
  categoryPlans,
  menuWeeks,
  menuItems,
  mealSelections,
  customMealPricing,
  menuSideDefaults,
  menuDaySides,
  notifications,
  notificationOutbox,
  notificationPrefs,
  notificationTemplate,
  messageSuppression,
  phoneVerification,
  campaign,
  campaignContent,
  contactList,
  contactListMember,
  orders,
  payments,
  orderAddons,
  orderActivities,
  organization,
  member,
  invitation,
  organizationRole,
  ownerPool,
  promotions,
  referrals,
  relayBlockQueue,
  relayOutbox,
  runtimeLeases,
  otpThrottle,
  paymentEffects,
  rateLimit,
  sectionSeen,
  stripeEvents,
  subscriptionPauses,
  tickets,
  ticketMessages,
  trialSettings,
  deliveryZones,
  deliveryTypes,
  deliveryZoneTypes,
  deliveryChargeConfigs,
  deliveryStrategyGroups,
  deliveryStrategyConnections,
  deliveryStrategies,
  addressTags,
  customerAddresses,
  walletLedger,
  eventPayout,
  coinRate,
  fileSystem,
  filesAccessPath,
  filesSecuredAccessKey,
  discounts,
  shortLinks,
  reviewNudges,
  whatsappSessions,
  whatsappLinks,
  whatsappCodes,
  whatsappMessages,
} = buildTables(tableDefs, "sqlite");
