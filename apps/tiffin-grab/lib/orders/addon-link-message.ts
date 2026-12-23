import { formatMoney } from "@foundry/commons";
import type { AddonRequest } from "@/db/schema/orders.types";
import { formatEpoch } from "@/lib/format/datetime";

/** WhatsApp-ready text for an open add-on pay link (*bold* renders there). */
export function addonWhatsAppMessage(i: {
  fullName: string;
  orderRef: string;
  request: AddonRequest;
  expiresAt: number;
  payUrl: string;
  currency: string;
  timezone: string;
}): string {
  const money = (n: number) => formatMoney(n, i.currency);
  const { request } = i;
  const first = i.fullName.trim().split(/\s+/)[0];
  const taxNames = request.taxes.map((t) => `${t.name} (${t.ratePct}%)`).join(" + ");
  return [
    `Hi${first ? ` ${first}` : ""}! Add-ons for your TiffinGrab order *${i.orderRef}*:`,
    "",
    ...request.lines.map((l) => `${l.label}: ${money(l.amount)}`),
    ...(request.taxTotal > 0 ? [`${taxNames || "Tax"}: ${money(request.taxTotal)}`] : []),
    `*Total: ${money(request.amountDue)}*`,
    "",
    `Please pay by ${formatEpoch(i.expiresAt, { mode: "datetime", timeZone: i.timezone, withZone: true })}:`,
    i.payUrl,
    "Sign in with your email to pay.",
  ].join("\n");
}
