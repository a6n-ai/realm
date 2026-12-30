import { buildTables } from "@foundry/database/factory";
import { appDef } from "./app";
import { accountDef, rateLimitDef, sessionDef, usersDef, verificationDef } from "./auth";
import { auditLogDef } from "./audit";
import { fileSystemDef, filesAccessPathDef, filesSecuredAccessKeyDef } from "./files";
import { invitationDef, memberDef, organizationDef } from "./organizations";
import { childrenDef } from "./children";
import { bookingChildrenDef, bookingsDef, studioSessionOccurrencesDef, studioSessionsDef } from "./studio";
import { ledgerEntriesDef, paymentsDef } from "./payments";
import { couponRedemptionsDef, couponsDef, discountsDef } from "./discounts";
import { coinRateDef, eventPayoutDef, walletLedgerDef } from "./wallet";
import { friendshipsDef } from "./friends";
import { ticketMessagesDef, ticketsDef } from "./tickets";
import { personalizationAnswersDef, personalizationQuestionsDef } from "./personalization";
import { campaignDef, campaignContentDef, contactListDef, contactListMemberDef, messageSuppressionDef, notificationOutboxDef, notificationPrefsDef, notificationTemplateDef, notificationsDef, phoneVerificationDef } from "./notifications";

export const {
  app,
  account,
  rateLimit,
  session,
  users,
  verification,
  auditLog,
  fileSystem,
  filesAccessPath,
  filesSecuredAccessKey,
  invitation,
  member,
  organization,
  children,
  bookingChildren,
  bookings,
  studioSessionOccurrences,
  studioSessions,
  ledgerEntries,
  payments,
  couponRedemptions,
  coupons,
  discounts,
  coinRate,
  eventPayout,
  walletLedger,
  friendships,
  ticketMessages,
  tickets,
  personalizationAnswers,
  personalizationQuestions,
  campaign,
  campaignContent,
  contactList,
  contactListMember,
  messageSuppression,
  notificationOutbox,
  notificationPrefs,
  notificationTemplate,
  notifications,
  phoneVerification,
} = buildTables(
  {
    app: appDef,
    account: accountDef,
    rateLimit: rateLimitDef,
    session: sessionDef,
    users: usersDef,
    verification: verificationDef,
    auditLog: auditLogDef,
    fileSystem: fileSystemDef,
    filesAccessPath: filesAccessPathDef,
    filesSecuredAccessKey: filesSecuredAccessKeyDef,
    invitation: invitationDef,
    member: memberDef,
    organization: organizationDef,
    children: childrenDef,
    bookingChildren: bookingChildrenDef,
    bookings: bookingsDef,
    studioSessionOccurrences: studioSessionOccurrencesDef,
    studioSessions: studioSessionsDef,
    ledgerEntries: ledgerEntriesDef,
    payments: paymentsDef,
    couponRedemptions: couponRedemptionsDef,
    coupons: couponsDef,
    discounts: discountsDef,
    coinRate: coinRateDef,
    eventPayout: eventPayoutDef,
    walletLedger: walletLedgerDef,
    friendships: friendshipsDef,
    ticketMessages: ticketMessagesDef,
    tickets: ticketsDef,
    personalizationAnswers: personalizationAnswersDef,
    personalizationQuestions: personalizationQuestionsDef,
    campaign: campaignDef,
    campaignContent: campaignContentDef,
    contactList: contactListDef,
    contactListMember: contactListMemberDef,
    messageSuppression: messageSuppressionDef,
    notificationOutbox: notificationOutboxDef,
    notificationPrefs: notificationPrefsDef,
    notificationTemplate: notificationTemplateDef,
    notifications: notificationsDef,
    phoneVerification: phoneVerificationDef,
  },
  "sqlite",
);

export * from "./app";
export * from "./auth";
export * from "./audit";
export * from "./files";
export * from "./organizations";
export * from "./children";
export * from "./studio";
export * from "./payments";
export * from "./discounts";
export * from "./wallet";
export * from "./friends";
export * from "./tickets";
export * from "./personalization";
export * from "./notifications";
