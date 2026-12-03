import { BRAND_HOST } from "@/lib/brand";
import type { Metadata } from "next";
import { Callout, Clause, LegalPage, List, Mail, Sub, type KeyPoint } from "@/components/marketing/legal";
import { legalMeta } from "@/lib/landing/meta";
import { LEGAL_ENTITY, PAUSE_NOTICE_HOURS, POLICY_CURRENCY } from "@/lib/landing/policy-facts";

export const metadata: Metadata = legalMeta("Terms and conditions", "The terms that govern ordering from and subscribing to TiffinGrab in Ontario, Canada.", "/terms");
export const revalidate = 86400;
export const dynamic = "error";

const ALLERGENS = [
  ["Gluten / wheat", "HIGH", "Roti, naan, thepla, flour-based items"],
  ["Dairy", "HIGH", "Curries, rice, paneer, desserts"],
  ["Tree nuts", "HIGH", "Gravies, biryani, sweets"],
  ["Peanuts", "HIGH", "Chutneys, snacks, some curries"],
  ["Sesame / soy / eggs", "MOD", "Various menu items"],
] as const;


const SECTIONS = [
  "Parties & definitions",
  "Eligibility & account",
  "Services",
  "Payment & billing",
  "Subscriptions & changes",
  "Allergens & food safety",
  "Acceptable use",
  "Intellectual property",
  "Limitation of liability",
  "Disputes & governing law",
  "General",
] as const;

const KEY_POINTS: KeyPoint[] = [
  { text: "You must be 18 or older (or have a guardian's consent) and live in an area we deliver to.", section: 2 },
  { text: `Prices are in ${POLICY_CURRENCY}, before tax, and plans are paid upfront. A saved card can be charged automatically for renewals you agreed to and for amounts you owe. You can remove it any time in your account settings.`, section: 4 },
  { text: `Pause a single day in your account until the cutoff the night before, or ask us ${PAUSE_NOTICE_HOURS} hours ahead to pause your whole plan. Unused days may be credited to the end of your plan, not refunded in cash.`, section: 5 },
  { text: "Our kitchen handles gluten, dairy, tree nuts, peanuts, sesame, soy, and eggs. Our food is not suitable for severe allergies.", section: 6 },
  { text: "If something goes wrong, our liability is limited to what you paid for that order or period in the last 30 days.", section: 9 },
  { text: "Ontario and Canadian law apply, and disputes go to Ontario courts.", section: 10 },
];

export default function TermsPage() {
  return (
    <LegalPage title="Terms & conditions" intro="The agreement between you and TiffinGrab when you order or subscribe: who can order, how billing and plans work, allergens, and what each side is responsible for." current="/terms" sections={SECTIONS} keyPoints={KEY_POINTS}>
      <Callout>
        <strong>Binding agreement.</strong> By using {BRAND_HOST}, placing an order, or subscribing, you agree to these
        Terms with TiffinGrab. If you disagree, do not use our services. These Terms are governed by the laws of Ontario
        and Canada.
      </Callout>

      <Clause n={1} title={SECTIONS[0]}>
        <List
          items={[
            <><strong>“TiffinGrab”</strong> means {LEGAL_ENTITY}, operating in Ontario, Canada under the registered business name Tiffin Grab.</>,
            <><strong>“Customer”, “you”</strong> means anyone who browses, registers, or orders through our website or channels.</>,
            <><strong>“Services”</strong> means meal preparation, packaging, delivery, subscriptions, and related offerings.</>,
            <><strong>“Agreement”</strong> means these Terms together with our Privacy, Refund, and Delivery policies.</>,
          ]}
        />
      </Clause>

      <Clause n={2} title={SECTIONS[1]}>
        <p className="m-0">You must:</p>
        <List
          items={[
            "Be at least 18, or have verifiable guardian consent;",
            "Provide a deliverable address in our service areas;",
            "Provide accurate payment and contact information; and",
            "Not be suspended from our platform for abuse or fraud.",
          ]}
        />
        <p className="m-0">
          We may refuse service or cancel orders where requirements are not met. You are responsible for activity on your
          account. Notify us at <Mail /> of unauthorized use.
        </p>
      </Clause>

      <Clause n={3} title={SECTIONS[2]}>
        <p className="m-0">
          We deliver fresh, home-style meals in select GTA areas. Availability, menus, and service areas may change. We
          may modify or pause services with reasonable notice where feasible.
        </p>
        <Callout>
          <strong>Note:</strong> Review the current weekly menu before ordering. Ingredients and areas may change.
        </Callout>
      </Clause>

      <Clause n={4} title={SECTIONS[3]}>
        <Sub title="4.1 Payment">
          <p className="m-0">
            Fees are due at purchase unless we agree otherwise in writing. You pay by <strong>card</strong>, processed securely
            by Stripe, or by <strong>Interac e-Transfer</strong>. With an Interac e-Transfer, deliveries start once we confirm
            the transfer.
          </p>
        </Sub>
        <Sub title="4.2 Currency & pricing">
          <p className="m-0">
            Prices are in <strong>{POLICY_CURRENCY}</strong> and exclude applicable taxes, which are shown before you pay. We may change
            prices with reasonable notice; changes do not apply retroactively to active prepaid periods.
          </p>
        </Sub>
        <Sub title="4.3 Subscriptions">
          <p className="m-0">
            Plans are typically billed upfront for the selected duration. A plan renews on a saved card only if you have agreed
            to that renewal, its price and the date we will charge it. You can cancel it before that date by emailing <Mail />.
          </p>
        </Sub>
        <Sub title="4.4 Saved cards and automatic charges">
          <p className="m-0">
            By paying with a card, you agree that Stripe saves it securely and that we may start payments on it, including
            when you are not on our site, for:
          </p>
          <List
            items={[
              "Renewing your plan, if you have agreed to renewal;",
              "Plan changes, add-ons and extras you ask for; and",
              "Unpaid amounts on your orders.",
            ]}
          />
          <p className="m-0">
            <strong>When:</strong> on the day the amount falls due. Renewals recur at the end of each plan period; other charges
            happen as they arise, with no fixed schedule.
          </p>
          <p className="m-0">
            <strong>How much:</strong> the price shown or confirmed to you for that renewal, change or order, plus applicable
            taxes and any card fee shown to you.
          </p>
          <p className="m-0">
            <strong>Changing this:</strong> you can change this at any time in your account settings. Under Account, Payment
            methods, remove a saved card and we can no longer charge it. Paying by card again saves the card you use. You can also
            email <Mail /> before the charge date. Removing a card does not cancel amounts you already owe. Refunds follow our
            Refund Policy.
          </p>
        </Sub>
        <Sub title="4.5 Unconfirmed payments">
          <p className="m-0">
            We may hold deliveries until staff confirm your Interac e-Transfer. A dispute or reversal for service we
            legitimately delivered breaches this Agreement and may result in suspension and recovery of costs.
          </p>
        </Sub>
      </Clause>

      <Clause n={5} title={SECTIONS[4]}>
        <p className="m-0">Plans are non-transferable and tied to the registered delivery address unless we approve a change.</p>
        <p className="m-0">
          <strong>Pausing:</strong> you can pause a single day in your account until the cutoff the night before. To pause your whole
          plan, ask us at least <strong>{PAUSE_NOTICE_HOURS} hours</strong> before the next delivery via WhatsApp or email; unused days
          may be credited to the end of the period (not cash).
        </p>
        <p className="m-0">
          <strong>Address changes:</strong> require advance notice and serviceability confirmation; out-of-area moves may
          follow the Refund Policy.
        </p>
      </Clause>

      <Clause n={6} title={SECTIONS[5]}>
        <Callout tone="warn">
          <strong>Allergen warning:</strong> Meals are prepared in a <strong>shared kitchen</strong> where gluten, dairy,
          tree nuts, peanuts, sesame, soy, eggs, and other allergens may be present. <strong>Cross-contact is
          possible.</strong> Our food is <strong>not suitable</strong> for severe or life-threatening allergies.
        </Callout>
        <Sub title="6.1 Kitchen presence (summary)">
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full min-w-[480px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-2 pr-4 font-semibold">Allergen</th>
                  <th className="py-2 pr-4 font-semibold">Presence</th>
                  <th className="py-2 font-semibold">Common sources</th>
                </tr>
              </thead>
              <tbody>
                {ALLERGENS.map(([name, level, sources]) => (
                  <tr key={name} className="border-b last:border-0">
                    <td className="py-2 pr-4">{name}</td>
                    <td className="py-2 pr-4 font-semibold">{level}</td>
                    <td className="text-muted-foreground py-2">{sources}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Sub>
        <p className="m-0">
          <strong>Your responsibility:</strong> You assess suitability for your health needs. By ordering you accept
          shared-kitchen risk. We do not guarantee absence of any allergen. Consult a professional if unsure.
        </p>
        <p className="m-0">
          <strong>Liability cap for reactions:</strong> To the maximum extent permitted by law, we are not liable for
          allergic reactions where risks were disclosed as above.
        </p>
      </Clause>

      <Clause n={7} title={SECTIONS[6]}>
        <p className="m-0">
          You will not submit fraudulent claims, harass staff or couriers, dispute a payment for service we delivered, break the law, or share
          account access to evade plan rules. Breach may mean immediate termination without refund.
        </p>
      </Clause>

      <Clause n={8} title={SECTIONS[7]}>
        <p className="m-0">
          Site content, branding, menus, and media are owned by TiffinGrab or licensors. No copying or commercial reuse
          without written permission.
        </p>
      </Clause>

      <Clause n={9} title={SECTIONS[8]}>
        <p className="m-0">
          To the fullest extent permitted by law, our aggregate liability for a claim is limited to the{" "}
          <strong>amount you paid for the specific order or subscription period</strong> giving rise to the claim in the
          preceding 30 days (or as law requires). We are not liable for indirect or consequential damages. Service may be
          interrupted; that alone is not a breach.
        </p>
        <p className="m-0">
          <strong>Force majeure:</strong> We are not liable for delays or failures outside reasonable control (weather,
          government action, infrastructure, etc.).
        </p>
      </Clause>

      <Clause n={10} title={SECTIONS[9]}>
        <p className="m-0">
          These Terms are governed by <strong>Ontario and Canadian federal law</strong>. Disputes should first be
          negotiated in good faith. If unresolved, courts in Ontario have exclusive jurisdiction, to the extent permitted.
        </p>
      </Clause>

      <Clause n={11} title={SECTIONS[10]}>
        <List
          items={[
            <><strong>Entire agreement:</strong> These Terms and the linked policies replace prior oral or inconsistent terms.</>,
            <><strong>Severability, waiver, assignment:</strong> Standard provisions apply as permitted by law.</>,
            <><strong>Changes:</strong> We may update Terms; continued use after the posted effective date means acceptance.</>,
            <><strong>Notices:</strong> <Mail /></>,
          ]}
        />
      </Clause>
    </LegalPage>
  );
}
