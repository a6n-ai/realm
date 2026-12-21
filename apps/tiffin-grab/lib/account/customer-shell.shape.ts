import { resolveMode } from "@/lib/mode/resolve";
import type { PlanType } from "@/db/schema/enums";
import type { WeeklyCutoff } from "@/lib/settings/cutoff-hour";

export type ShellRequest = { host: string | null; cookies: Parameters<typeof resolveMode>[1]; route?: string };

export type ShellInputs = {
  user: { publicId: string; name: string | null; image: string | null };
  settings: { timezone: string; cutoffHour: number; currency: string; weeklyCutoffs: Readonly<Record<string, WeeklyCutoff>> };
  coinBalance: number;
  coinValue: number | null;
  staffReplies: Record<string, number>;
  notifyBootstrap: { url: string; token: string } | undefined;
  modes: PlanType[];
  open: PlanType[] | undefined;
};

export function shapeCustomerShell(i: ShellInputs, { host, cookies, route = "/me" }: ShellRequest) {
  const mode = resolveMode(host, cookies, i.modes, route, i.open);
  return {
    timezone: i.settings.timezone,
    cutoffHour: i.settings.cutoffHour,
    // Health closes a whole week on one weekday; the header counts down to that, not to the daily hour.
    weekly: i.settings.weeklyCutoffs[mode] ?? null,
    currency: i.settings.currency,
    coinBalance: i.coinBalance,
    coinValue: i.coinValue,
    userPublicId: i.user.publicId,
    userName: i.user.name ?? null,
    userImage: i.user.image ?? null,
    staffReplies: i.staffReplies,
    notifyBootstrap: i.notifyBootstrap,
    mode,
    showModeSwitch: i.modes.length > 1,
  };
}
