/** The colours a plan badge can wear. The database stores the name, never a class or a CSS value. */
export const BADGE_COLORS = ["green", "amber", "red", "blue", "purple", "grey"] as const;
export type BadgeColor = (typeof BADGE_COLORS)[number];
export const BADGE_TEXT_MAX = 24;

/** What a plan carries to a customer screen. */
export type PlanBadgeData = { tagLabel: string | null; tagColor: string | null };
