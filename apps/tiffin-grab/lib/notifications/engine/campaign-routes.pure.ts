import type { campaignChecklist } from "@relay/engine";

export type ChecklistItem = ReturnType<typeof campaignChecklist>["blocking"][number];
export type RouteError = { error: string; status: number; blocking?: ChecklistItem[] };

/** Pure schedule rule: a future time schedules, null unschedules, and only draft/scheduled may change. */
export function scheduleDecision(input: {
  status: string;
  scheduledAt: number | null;
  now: number;
}): { status: "draft" | "scheduled"; scheduledAt: number | null } | RouteError {
  if (input.status !== "draft" && input.status !== "scheduled") {
    return { error: "This campaign has already started sending", status: 409 } as const;
  }
  if (input.scheduledAt === null) return { status: "draft", scheduledAt: null } as const;
  if (input.scheduledAt <= input.now) return { error: "Pick a time in the future", status: 422 } as const;
  return { status: "scheduled", scheduledAt: input.scheduledAt } as const;
}
