import { resolveMode } from "@/lib/mode/resolve";
import type { PlanType } from "@/db/schema/enums";

export type ShellRequest = { host: string | null; cookies: Parameters<typeof resolveMode>[1]; route?: string };

export type ShellInputs = {
  user: { publicId: string; name: string | null; image: string | null };
  settings: { timezone: string; cutoffHour: number; currency: string };
  coinBalance: number;
  coinValue: number | null;
  staffReplies: Record<string, number>;
  notifyBootstrap: { url: string; token: string } | undefined;
  modes: PlanType[];
  open: PlanType[] | undefined;
};

export function shapeCustomerShell(i: ShellInputs, { host, cookies, route = "/me" }: ShellRequest) {
  return {
    timezone: i.settings.timezone,
    cutoffHour: i.settings.cutoffHour,
    currency: i.settings.currency,
    coinBalance: i.coinBalance,
    coinValue: i.coinValue,
    userPublicId: i.user.publicId,
    userName: i.user.name ?? null,
    userImage: i.user.image ?? null,
    staffReplies: i.staffReplies,
    notifyBootstrap: i.notifyBootstrap,
    mode: resolveMode(host, cookies, i.modes, route, i.open),
    showModeSwitch: i.modes.length > 1,
  };
}
