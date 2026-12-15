export type InquiryStagePure = "new" | "contacted" | "quoted" | "follow_up" | "converted" | "lost";

export const STAGE_RANK: Record<InquiryStagePure, number> = {
  follow_up: 5,
  contacted: 4,
  quoted: 4,
  new: 3,
  converted: 2,
  lost: 1,
};

export const stageRank = (stage: InquiryStagePure): number => STAGE_RANK[stage];

export const FILLABLE_FIELDS = [
  "fullName",
  "phone",
  "whatsappPhone",
  "email",
  "postalCode",
  "zoneId",
  "planInterest",
  "mealSizeInterest",
  "frequencyKeyInterest",
  "personsInterest",
  "eatingDaysInterest",
  "preferredStart",
] as const;

export type Fillable = (typeof FILLABLE_FIELDS)[number];

export const IDENTIFIERS = ["phone", "whatsappPhone", "email"] as const;
export type Identifier = (typeof IDENTIFIERS)[number];

export const isEmpty = (v: unknown): boolean =>
  v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);

export type InquiryEvent = "inquiry_created" | "inquiry_follow_up" | "inquiry_converted" | "inquiry_reinquiry";
