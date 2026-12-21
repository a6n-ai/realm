import type { contactPageData } from "@/lib/landing/contact.page-data";
import { BreadcrumbSchema } from "@/components/landing/breadcrumb-schema";
import Link from "@/lib/web/link";
import { PageIntro } from "@/components/landing/public-shell-view";
import { BUSINESS_ADDRESS_LINE, CONTACT_EMAIL, CONTACT_PHONE, SUPPORT_E164 } from "@/lib/brand";
import { ContactForm } from "@/app/site/[org]/(brand)/contact/contact-form";
import type { ReactNode } from "react";
import { ONLINE_ALWAYS } from "@/lib/landing/policy-facts";

export const contactHoursRow = (line: string) => (
  <div className="tg-split__row"><strong>Support hours</strong><span>{line}</span></div>
);

export function ContactPageView({ defaultCountry, whatsapp, origin, hours }: Awaited<ReturnType<typeof contactPageData>> & { origin?: string; hours: ReactNode }) {
  return (
    <div className="tg-wrap tg-section tg-split">
      <BreadcrumbSchema name="Contact" path="/contact" origin={origin} />
      <div className="tg-stack">
        <PageIntro
          eyebrow="Contact"
          title={<>Ask us <span className="c-accent">anything.</span></>}
          lede="A plan question, a new area, a change to an order. Add your postal code and we will tell you whether we deliver to you."
        />
        {/* Visible on every screen: Google's business check must be able to reach a person without the form. */}
        <div className="tg-card tg-rows">
          <a href={`mailto:${CONTACT_EMAIL}`} className="tg-split__row"><strong>Email</strong><span>{CONTACT_EMAIL}</span></a>
          <a href={`tel:+${SUPPORT_E164}`} className="tg-split__row"><strong>Phone and WhatsApp</strong><span>{CONTACT_PHONE}</span></a>
          {whatsapp ? <a href="/wa" className="tg-split__row"><strong>WhatsApp</strong><span>Chat with us</span></a> : null}
          <div className="tg-split__row"><strong>Address</strong><span>{BUSINESS_ADDRESS_LINE}</span></div>
          {hours}
          <div className="tg-split__row"><strong>Online, 24/7</strong><span>{ONLINE_ALWAYS}</span></div>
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
