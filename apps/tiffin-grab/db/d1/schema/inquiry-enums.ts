export const inquiryLostReason = { enumValues: [
  "price", "out_of_zone", "no_response", "chose_competitor", "not_ready", "other", "asked_to_stop",
] as const };
export const renewalStatus = { enumValues: [
  "renewed", "unresponsive", "not_renewed", "expected", "follow_up", "pending_payment",
] as const };
export const renewalStatusSource = { enumValues: ["staff", "auto"] as const };
