import type { Metadata } from "next";
import { Callout, Clause, LegalPage, List, Mail, Sub, type KeyPoint } from "@/components/marketing/legal";
import { legalMeta } from "@/lib/landing/meta";
import { COMPLAINT_RETENTION_YEARS, PAYMENT_METHODS, PRIVACY_RESPONSE_DAYS, RETENTION_YEARS, TAX_RECORD_YEARS } from "@/lib/landing/policy-facts";

export const metadata: Metadata = legalMeta("Privacy policy", "How TiffinGrab collects, uses, and protects personal information under PIPEDA and Ontario law.", "/privacy");
export const revalidate = 86400;
export const dynamic = "error";


const SECTIONS = [
  "Information we collect",
  "How we use information",
  "We do not sell your data",
  "Limited sharing",
  "Security",
  "Retention",
  "Your rights (PIPEDA)",
  "Cookies & tracking",
  "Children’s privacy",
] as const;

const KEY_POINTS: KeyPoint[] = [
  { text: "We collect only what we need to deliver: your name, contact details, address, and order details.", section: 1 },
  { text: `You pay by ${PAYMENT_METHODS}. We keep the Interac transfer reference so staff can confirm it. We do not store banking logins or full card numbers.`, section: 1 },
  { text: "We never sell, rent, or trade your personal information.", section: 3 },
  { text: "We send marketing only if you opt in, and you can unsubscribe at any time.", section: 2 },
  { text: `We keep payment and tax records for ${TAX_RECORD_YEARS} years after their tax year, other account data up to ${RETENTION_YEARS} years after your last order, and complaint records up to ${COMPLAINT_RETENTION_YEARS} years.`, section: 6 },
  { text: `To see, correct, or delete your data, email us with the subject “Privacy Request”. We aim to reply within ${PRIVACY_RESPONSE_DAYS} days.`, section: 7 },
];

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" intro="What personal information TiffinGrab collects, why, who sees it, how long we keep it, and how to exercise your rights under PIPEDA." current="/privacy" sections={SECTIONS} keyPoints={KEY_POINTS}>
      <Callout>
        <strong>Commitment:</strong> TiffinGrab protects personal information in line with Canada’s{" "}
        <em>Personal Information Protection and Electronic Documents Act</em> (PIPEDA) and applicable Ontario law. This
        policy explains what we collect, how we use it, and your rights.
      </Callout>

      <Clause n={1} title={SECTIONS[0]}>
        <Sub title="1.1 You provide">
          <List
            items={[
              <><strong>Identity:</strong> name, phone, email;</>,
              <><strong>Delivery:</strong> address, unit, access notes;</>,
              <><strong>Orders:</strong> plan, preferences, order history, optional dietary notes; and</>,
              <><strong>Messages:</strong> email, WhatsApp, contact form.</>,
            ]}
          />
        </Sub>
        <Sub title="1.2 Payments">
          <p className="m-0">
            You pay by <strong>{PAYMENT_METHODS}</strong>. For an Interac e-Transfer we may keep the amount, the transfer
            reference, and a screenshot you upload so staff can confirm the payment. Card payments are processed by Stripe;
            we do not store full card numbers or CVV on our servers. Stripe keeps your saved card so we can charge it as our Terms describe. You can remove it at any time in your account settings, under Payment methods. <strong>We do not store your banking login or full
            account number.</strong>
          </p>
        </Sub>
        <Sub title="1.3 Technical data">
          <p className="m-0">We may collect IP address, browser, device, pages viewed, and timing via cookies and server logs.</p>
        </Sub>
      </Clause>

      <Clause n={2} title={SECTIONS[1]}>
        <p className="m-0">We use personal data to:</p>
        <List
          items={[
            "Process, fulfil, and deliver orders;",
            "Manage subscriptions and accounts;",
            "Send operational updates (delivery, schedule changes);",
            "Respond to support requests;",
            "Meet legal obligations in Ontario and Canada;",
            "Detect fraud, chargebacks, and abuse; and",
            "Improve our service using aggregated or anonymized analytics.",
          ]}
        />
        <p className="m-0">
          <strong>Marketing:</strong> Promotional messages only if you opt in. Unsubscribe anytime (link or reply
          instructions). We do not send unsolicited marketing without consent.
        </p>
      </Clause>

      <Clause n={3} title={SECTIONS[2]}>
        <Callout>
          <strong>Explicit commitment:</strong> TiffinGrab does not sell, rent, trade, or transfer your personal information
          to third parties for their marketing or advertising.
        </Callout>
      </Clause>

      <Clause n={4} title={SECTIONS[3]}>
        <p className="m-0">We share data only as needed:</p>
        <List
          items={[
            <><strong>Delivery:</strong> name, address, instructions to complete delivery;</>,
            <><strong>Payments:</strong> card payments are processed by Stripe; Interac e-Transfer details stay with us so staff can confirm payment;</>,
            <><strong>Service providers:</strong> Amazon Web Services (database, email and address lookup), Cloudflare (hosting, file storage and security), OptimoRoute (delivery routing), Stripe (card payments) and, only with your consent, Google Analytics and Meta. Some store or process data in the United States or elsewhere outside Canada, where authorities may access it under local law;</>,
            <><strong>Legal:</strong> when required by law or valid legal process; and</>,
            <><strong>Business transfers:</strong> a successor must honour similar protections.</>,
          ]}
        />
        <p className="m-0">Processors and partners are bound to confidentiality and purpose limitation.</p>
      </Clause>

      <Clause n={5} title={SECTIONS[4]}>
        <p className="m-0">
          We use reasonable technical and organizational measures, including TLS in transit and access controls on a
          need-to-know basis. Card data is handled by Stripe. No
          online system is perfectly secure; we will notify you of breaches as required by law.
        </p>
      </Clause>

      <Clause n={6} title={SECTIONS[5]}>
        <p className="m-0">
          We keep payment and tax records for <strong>{TAX_RECORD_YEARS} years</strong> after the end of the tax year they relate to.
          Other account data is kept while your account is active and up to <strong>{RETENTION_YEARS} years</strong> after your last
          order, and communications tied to complaints up to <strong>{COMPLAINT_RETENTION_YEARS} years</strong>. After that, data is
          deleted or anonymized where permitted.
        </p>
      </Clause>

      <Clause n={7} title={SECTIONS[6]}>
        <p className="m-0">
          You may request access, correction, deletion (subject to legal holds), and withdrawal of consent for
          non-essential uses. You may complain to the <strong>Office of the Privacy Commissioner of Canada</strong> at{" "}
          <a href="https://www.priv.gc.ca" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">priv.gc.ca</a>.
        </p>
        <p className="m-0">
          Our <strong>Privacy Officer</strong> is responsible for how we handle personal information. Email <Mail /> with subject{" "}
          <strong>“Privacy Request”</strong>. We aim to respond within <strong>{PRIVACY_RESPONSE_DAYS} days</strong>.
        </p>
      </Clause>

      <Clause n={8} title={SECTIONS[7]}>
        <p className="m-0">
          We use essential cookies to run the site: they keep you signed in, remember your delivery area, and carry a
          referral code through checkout. These do not need your consent. With your consent we also use Google Analytics
          and the Meta (Facebook) pixel, in your browser and from our servers, to understand which pages are visited and
          which ads brought you here. Both stay off until you accept them, and
          you can change your choice at any time with &ldquo;Cookie settings&rdquo; at the foot of every page. Your choice
          is kept for 12 months, then we ask again.
        </p>
      </Clause>

      <Clause n={9} title={SECTIONS[8]}>
        <p className="m-0">
          Our services are not directed to children under 18. If you believe a minor submitted personal data, contact us
          and we will delete it promptly where appropriate.
        </p>
      </Clause>
    </LegalPage>
  );
}
