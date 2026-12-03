import { BreadcrumbSchema } from "@/components/landing/breadcrumb-schema";
import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro } from "@/components/landing/public-shell";
import { BUSINESS_ADDRESS_LINE, CONTACT_EMAIL, CONTACT_PHONE, SUPPORT_E164 } from "@/lib/brand";
import { getAppSettings } from "@/lib/settings";
import { ContactForm } from "./contact-form";
import { SupportHoursLine } from "@/components/marketing/support-hours-line";
import { pageMeta } from "@/lib/landing/meta";

export const metadata: Metadata = pageMeta("Contact TiffinGrab: Plans, Delivery & Orders", "Ask about a tiffin plan, your delivery area or an order. Add your postal code and we tell you whether we deliver to you in the Greater Toronto Area.", "/contact");
export const revalidate = 3600;
export const dynamic = "error";

export default async function ContactPage() {
  const { defaultCountry } = await getAppSettings();

  return (
    <div className="tg-wrap tg-section tg-split">
      <BreadcrumbSchema name="Contact" path="/contact" />
      <div className="tg-stack">
        <PageIntro
          eyebrow="Contact"
          title={<>Ask us <span className="c-accent">anything.</span></>}
          lede="A plan question, a new area, a change to an order. Add your postal code and we will tell you whether we deliver to you."
        />
        {/* Visible on every screen: a shopper (and Google's business check) must be able to reach a person without the form. */}
        <div className="tg-card tg-rows">
          <a href={`mailto:${CONTACT_EMAIL}`} className="tg-split__row"><strong>Email</strong><span>{CONTACT_EMAIL}</span></a>
          <a href={`tel:+${SUPPORT_E164}`} className="tg-split__row"><strong>Phone and WhatsApp</strong><span>{CONTACT_PHONE}</span></a>
          <div className="tg-split__row"><strong>Address</strong><span>{BUSINESS_ADDRESS_LINE}</span></div>
          <SupportHoursLine render={(line) => <div className="tg-split__row"><strong>Support hours</strong><span>{line}</span></div>} />
        </div>
        <div className="tg-card tg-rows hidden lg:block">
          <Link href="/locations" className="tg-split__row"><strong>Delivery areas</strong><span>Check your postal code on the map</span></Link>
          <Link href="/faq" className="tg-split__row"><strong>Questions we get</strong><span>Pausing, moving days, payment</span></Link>
          <Link href="/menu" className="tg-split__row"><strong>This week&apos;s menu</strong><span>Every dish, day by day</span></Link>
        </div>
      </div>
      <div className="tg-card tg-form p-6 sm:p-8">
        <ContactForm defaultCountry={defaultCountry} />
      </div>
    </div>
  );
}
