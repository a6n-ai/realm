import { problem } from "@foundry/routes";
import { appendUnsubscribeFooter, buildUnsubscribeUrl, campaignBrandColumn } from "@relay/engine";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { campaign, campaignTables } from "@/db/d1/schema";
import { adminRoute } from "@/lib/notifications/admin-route";
import { emailByPublicId } from "@/lib/identity/user-ids";
import { getSession } from "@/lib/auth/session.d1";
import { getEmailProvider, getMarketingEmailProvider } from "@/lib/email/provider";
import { campaignConfig } from "@/lib/notifications/campaign-config";
import { campaignIdFromReferer, campaignSender } from "@/lib/notifications/campaign-sender";

/**
 * Send a pre-rendered template (html/text from the client editor) to the acting
 * admin's email. Shared by event templates and campaigns' "Send test"
 * (EmailTemplateBuilder); `marketing` (campaigns) sends it the way a real
 * campaign goes out: the campaign's From address plus the CASL footer.
 */
export const POST = adminRoute(async (req) => {
  const { subject, html, text, to, marketing } = await req.json();

  const publicId = (await getSession())?.user?.id;
  if (!publicId) return problem(401, "Unauthorized");
  const adminEmail = await emailByPublicId(publicId);
  if (!adminEmail) return problem(422, "Acting admin has no email address");

  // Default to the acting admin; allow an explicit recipient for cross-client testing.
  const recipient = typeof to === "string" && to.trim() ? to.trim() : adminEmail;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return problem(422, "Invalid recipient email");
  }

  // A test send should show the same footer a real recipient gets — this is
  // exactly where an admin would notice it's missing (see appendUnsubscribeFooter);
  // no config means no footer, same as a real send, rather than faking one.
  const config = marketing === true ? await campaignConfig() : undefined;
  // shortcut: the engine's test button sends no brand, so read the campaign from the page it was pressed on; drop when campaigns move to Relay.
  const campaignId = marketing === true ? campaignIdFromReferer(req.headers.get("referer")) : null;
  const [row] = campaignId
    ? await db.select({ brand: campaignBrandColumn(campaignTables)! }).from(campaign).where(eq(campaign.publicId, campaignId)).limit(1)
    : [];
  const brandFrom = campaignSender(row?.brand);
  const stamped = config
    ? appendUnsubscribeFooter(
        { html, text },
        {
          url: buildUnsubscribeUrl(config.unsubscribe.baseUrl, config.unsubscribe.secret, recipient),
          sender: brandFrom?.name ?? config.sender.name,
          address: config.sender.postalAddress,
        },
      )
    : { html, text };

  const from = brandFrom ?? (config?.sender.email ? { email: config.sender.email, name: config.sender.name } : undefined);
  // A brand campaign goes out on the marketing stream, so its test does too.
  await (brandFrom ? getMarketingEmailProvider() : getEmailProvider()).send({
    to: { email: recipient },
    from,
    subject: `[TEST] ${subject}`,
    html: stamped.html,
    text: stamped.text,
  });
  return { sent: true, footerIncluded: !!config };
});
