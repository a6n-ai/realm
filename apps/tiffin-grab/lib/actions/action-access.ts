/**
 * Every "use server" export is a public endpoint. Those that do not call one of the repo's guards are listed here, and
 * src/__tests__/actions-guarded.test.ts fails for any that is neither: `via` is the call that makes the check (the test
 * verifies the action still makes it); a public action says why that is safe.
 */
export const SELF_CHECKED_ACTIONS: Record<string, { via: string; why: string }> = {
  "app/(auth)/accept-invitation/actions.ts#acceptInvitationAction": { via: "signInEmailOTP", why: "the emailed one-time code is the credential" },
  "app/(auth)/login/actions.ts#verifyPinAction": { via: "getSession", why: "needs the locked session's user" },
  "app/(auth)/set-password/actions.ts#setInitialPassword": { via: "getSession", why: "sets the signed-in user's own password" },
  "app/(customer)/me/review-nudge-actions.ts#markReviewNudgeDone": { via: "getSession", why: "writes only the caller's own nudge row" },
  "app/(dashboard)/dashboard/search-actions.ts#globalSearch": { via: "isStaffRole", why: "non-staff get an empty result" },
  "app/(public)/resubscribe/actions.ts#confirmResubscribe": { via: "verifyResubscribeToken", why: "signed link for one address" },
  "lib/account/address-actions.ts#createMyAddress": { via: "scope", why: "scope() requires the customer and limits to their addresses" },
  "lib/account/address-actions.ts#updateSavedAddress": { via: "scope", why: "scope() requires the customer and limits to their addresses" },
  "lib/account/address-actions.ts#setMyDefaultAddress": { via: "scope", why: "scope() requires the customer and limits to their addresses" },
  "lib/account/address-actions.ts#archiveMyAddress": { via: "scope", why: "scope() requires the customer and limits to their addresses" },
  "lib/auth/organization-actions.ts#switchActiveOrganization": { via: "setActiveOrganization", why: "Better Auth refuses an organization the caller does not belong to" },
  "lib/checkout/actions.ts#confirmSubscription": { via: "placeSubscription", why: "placeSubscription refuses a caller with no session" },
  "lib/checkout/actions.ts#payCheckout": { via: "getSession", why: "signed-in only; reuses only the caller's own checkout" },
  "lib/landing/contact-actions.ts#createWebsiteInquiry": { via: "publicWriteRefusal", why: "public contact form behind captcha and rate limit" },
  "lib/wizard/actions.ts#checkExistingAccount": { via: "publicWriteRefusal", why: "public account lookup behind captcha and rate limit" },
  "lib/wizard/actions.ts#createCheckoutAccount": { via: "publicWriteRefusal", why: "public account creation behind captcha and rate limit" },
  "lib/payments/card-actions.ts#removeSavedCard": { via: "getSession", why: "removes a card of the signed-in user only" },
  "lib/payments/customer-actions.ts#claimPaymentAction": { via: "claimPaymentUnsafe", why: "checks the caller can manage the payment's order before storing proof" },
  "lib/payments/customer-actions.ts#emailReceiptAction": { via: "requireCustomerId", why: "then checks the order is the caller's" },
  "lib/payments/pay-actions.ts#confirmReturn": { via: "ownsPayment", why: "signed-in owner of the payment only" },
  "lib/payments/pay-actions.ts#newCustomerSession": { via: "getSession", why: "null without a session" },
  "lib/referrals/customer-actions.ts#enterReferralCode": { via: "currentUserId", why: "refuses without a signed-in user" },
  "lib/services/filter-usage.actions.ts#recordFilterUseAction": { via: "recordFilterUse", why: "the service records only for a signed-in actor" },
  "lib/services/filter-usage.actions.ts#filterRecommendationsAction": { via: "filterRecommendations", why: "the service returns nothing without an actor" },
  "lib/services/organizations-actions.ts#addMemberAction": { via: "addMemberChecked", why: "requires member:update in that organization and the right to grant the role" },
  "lib/services/organizations-actions.ts#removeMemberAction": { via: "removeMemberChecked", why: "requires the member permission in that organization" },
  "lib/services/section-seen.actions.ts#markReadAction": { via: "markRead", why: "the service writes only the signed-in user's row" },
  "lib/services/section-seen.actions.ts#markAllReadAction": { via: "markAllRead", why: "the service writes only the signed-in user's rows" },
  "lib/support/customer-actions.ts#createTicket": { via: "create", why: "ticketsService.create requires a session and raises the ticket as that user" },
  "lib/support/customer-actions.ts#replyTicket": { via: "assertCanReply", why: "owner or permitted staff, before anything is stored" },
  "lib/support/customer-actions.ts#rateTicket": { via: "rate", why: "ticketsService.rate allows only the ticket's customer" },
};

export const PUBLIC_ACTIONS: Record<string, string> = {
  "lib/auth/lock-actions.ts#lockSession": "sets the screen-lock cookie on the caller's own browser",
  "lib/auth/lock-actions.ts#clearLockSession": "deletes the caller's own screen-lock cookie; the sign-in form calls it before a session exists",
  "lib/meta/actions.ts#sendMetaClientEvent": "analytics event from a visitor: allowed event names only, and only with consent",
  "lib/mode/actions.ts#setMode": "sets the caller's own display-mode cookie",
  "lib/tenant/detect-location.ts#detectFranchiseByIp": "public list of locations, matched to the visitor's city",
  "lib/tenant/detect-location.ts#listLocationsAction": "public list of locations",
  "lib/wizard/actions.ts#listCheckoutPaymentMethods": "public checkout options",
  "lib/wizard/actions.ts#reprice": "public price quote computed on the server",
  "lib/wizard/actions.ts#validatePostal": "public delivery-area check",
  "lib/wizard/actions.ts#rememberReferralCode": "sets the caller's own referral cookie for a real code",
};
