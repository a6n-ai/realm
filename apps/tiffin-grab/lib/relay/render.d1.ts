import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { render } from "react-email";
import { appendUnsubscribeFooter } from "@relay/engine";
import { interpolate } from "@relay/email/interpolate";
import { Lead, MENU_REMINDER, MENU_REMINDER_MEALS, TEMPLATES } from "@/emails/transactional";
import type { Db } from "@/db/d1/client";
import { BRAND_NAME } from "@/lib/brand";
import { getBrandOrganizationAddress } from "@/lib/services/organizations.service.d1";
import type { RelayTemplateOverride } from "./client";
import { UNSUBSCRIBE_TOKEN, escapeVars, type RelayRenderRow, type RenderedEmail } from "./render.pure";

export { UNSUBSCRIBE_TOKEN, type RelayRenderRow, type RenderedEmail };

type Code = { subject: string; element: ReactElement };

const CODE_DEFAULTS = new Map<string, Code>([
  ...TEMPLATES.map((t): [string, Code] => [t.event, { subject: t.subject, element: t.element as ReactElement }]),
  ["menu_reminder", { subject: MENU_REMINDER.subject, element: MENU_REMINDER.element as ReactElement }],
]);

function withIntro(node: ReactNode, intro: string): ReactNode {
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  if (node.type === Lead) return cloneElement(node, undefined, intro);
  const { children } = node.props;
  return children === undefined ? node : cloneElement(node, undefined, Children.map(children, (c) => withIntro(c, intro)));
}

export type MarketingFooterConfig = {
  senderName?: string;
  postalAddress?: string | null;
};

/**
 * Renders an email template for Relay using code-defined templates.
 * D1 has no stored `notification_templates` table, so unknown events return `"missing"`.
 * Marketing mail appends the CASL unsubscribe footer with `UNSUBSCRIBE_TOKEN` using the brand org address.
 */
export async function renderRelayEmail(
  db: Db,
  row: RelayRenderRow,
  override: RelayTemplateOverride | null,
  footer?: MarketingFooterConfig,
): Promise<RenderedEmail | "disabled" | "missing"> {
  if (override?.enabled === false) return "disabled";
  const meal = row.event === "menu_reminder" && row.vars.meals === true;
  const code: Code | undefined = meal ? MENU_REMINDER_MEALS : CODE_DEFAULTS.get(row.event);
  if (!code) return "missing";

  const el = override?.intro && !meal ? (withIntro(code.element, override.intro) as ReactElement) : code.element;
  const html = await render(el);
  const text = await render(el, { plainText: true });
  const out: RenderedEmail = {
    subject: override?.subject && !meal ? interpolate(override.subject, row.vars) : interpolate(code.subject, row.vars),
    html: interpolate(html, escapeVars(row.vars) as Record<string, unknown>),
    text: interpolate(text, row.vars),
  };

  if (row.stream !== "marketing") return out;

  const postalAddress = footer?.postalAddress !== undefined ? footer.postalAddress : await getBrandOrganizationAddress(db);
  if (!postalAddress) throw new Error("marketing footer not configured");

  return {
    subject: out.subject,
    ...appendUnsubscribeFooter(out, {
      url: UNSUBSCRIBE_TOKEN,
      sender: footer?.senderName ?? BRAND_NAME,
      address: postalAddress,
    }),
  };
}
