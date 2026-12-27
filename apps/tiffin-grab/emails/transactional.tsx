/** Seeded once by db/seed-email-templates.tsx; @relay/engine fills `{{var}}` at send.
 * Inline styles and tables only: email clients ignore <style> and flexbox. */
import type { ReactNode } from "react";
import { Body, Container, Font, Head, Html, Img, Link, Preview, Section, Text } from "react-email";
import { OTP_TTL_MINUTES } from "@foundry/commons";
import { emailBaseUrl } from "@/lib/runtime/env";
import { BRANDS, type Brand } from "@/lib/brand";

// Links must be absolute and must never point at a dev host once seeded into prod.
const BASE = emailBaseUrl();

const C = {
  cream: "#FBF4E7",
  card: "#FFFFFF",
  ink: "#241F1B",
  muted: "#6E6558",
  hairline: "#E3DFD1",
  wash: "#F1EEE5",
  saffron: "#F06B1A",
  saffronWash: "#FBE3D2",
};
// Apple Mail and iOS load Poppins; other clients fall back to system sans.
const POPPINS: [number, string][] = [
  [400, "https://fonts.gstatic.com/s/poppins/v22/pxiEyp8kv8JHgFVrJJfecg.woff2"],
  [600, "https://fonts.gstatic.com/s/poppins/v22/pxiByp8kv8JHgFVrLEj6Z1xlFQ.woff2"],
  [700, "https://fonts.gstatic.com/s/poppins/v22/pxiByp8kv8JHgFVrLCz7Z1xlFQ.woff2"],
];
const FONT = "Poppins, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** The seeded TEMPLATES stay TiffinGrab. */
export function Layout({ preview, children, brand = "tiffingrab" }: { preview: string; children: ReactNode; brand?: Brand }) {
  const b = BRANDS[brand];
  const accent = brand === "healthgrab" ? b.accent : C.saffron;
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        {POPPINS.map(([weight, url]) => (
          <Font
            key={weight}
            fontFamily="Poppins"
            fallbackFontFamily={["Helvetica", "Arial", "sans-serif"] as never}
            webFont={{ url, format: "woff2" }}
            fontWeight={weight}
            fontStyle="normal"
          />
        ))}
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: C.cream, margin: 0, padding: "32px 12px", fontFamily: FONT, color: C.ink }}>
        <Container style={{ maxWidth: "560px", margin: "0 auto" }}>
          <Section style={{ padding: "0 8px 20px" }}>
            <table role="presentation" cellPadding={0} cellSpacing={0}>
              <tbody>
                <tr>
                  <td style={{ verticalAlign: "middle", paddingRight: "10px" }}>
                    <Img src={`${BASE}/brand/mark-email.png`} width="36" height="36" alt="" />
                  </td>
                  <td style={{ verticalAlign: "middle", fontSize: "18px", fontWeight: 700, letterSpacing: "-0.02em", color: C.ink }}>
                    {brand === "healthgrab" ? (
                      <>
                        Health<span style={{ color: accent }}>Grab</span>
                      </>
                    ) : (
                      <>
                        Tiffin <span style={{ color: accent }}>Grab</span>
                      </>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </Section>
          <Section
            style={{
              backgroundColor: C.card,
              border: `1px solid ${C.hairline}`,
              borderRadius: "24px",
              padding: "36px 32px 32px",
            }}
          >
            {children}
          </Section>
          <Footer brand={brand} />
        </Container>
      </Body>
    </Html>
  );
}

function Footer({ brand }: { brand: Brand }) {
  const name = BRANDS[brand].name;
  const link = { color: C.muted, textDecoration: "underline" };
  return (
    <Section style={{ padding: "24px 16px 8px", textAlign: "center" as const }}>
      <Text style={{ margin: "0 0 6px", fontSize: "13px", lineHeight: "20px", color: C.ink, fontWeight: 600 }}>
        {name}
      </Text>
      <Text style={{ margin: "0 0 10px", fontSize: "12px", lineHeight: "18px", color: C.muted }}>
        {brand === "healthgrab" ? "Balanced, portion-measured meals, delivered across the Greater Toronto Area." : "Home-style tiffins, cooked in small batches across the Greater Toronto Area."}
      </Text>
      <Text style={{ margin: "0 0 10px", fontSize: "12px", lineHeight: "18px", color: C.muted }}>
        <Link href={`${BASE}/me/account?section=notifications`} style={link}>
          Email preferences
        </Link>
        {"  ·  "}
        <Link href={`${BASE}/me/support`} style={link}>
          Help &amp; support
        </Link>
      </Text>
      <Text style={{ margin: 0, fontSize: "11px", lineHeight: "16px", color: C.muted }}>
        You're receiving this account email from {name}.
      </Text>
    </Section>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <Text
      style={{
        margin: "0 0 10px",
        fontSize: "12px",
        lineHeight: "16px",
        fontWeight: 600,
        letterSpacing: "0.25em",
        textTransform: "uppercase" as const,
        color: C.saffron,
      }}
    >
      {children}
    </Text>
  );
}

function Title({ lead, accent }: { lead: string; accent: string }) {
  return (
    <Text style={{ margin: "0 0 18px", fontSize: "28px", lineHeight: "34px", fontWeight: 700, letterSpacing: "-0.03em", color: C.ink }}>
      {lead} <em style={{ color: C.saffron, fontStyle: "italic" }}>{accent}</em>
    </Text>
  );
}

function P({ children }: { children: ReactNode }) {
  return <Text style={{ margin: "0 0 16px", fontSize: "16px", lineHeight: "24px", color: C.ink }}>{children}</Text>;
}

/** Relay's override.intro replaces this text: render.ts finds Lead elements in the tree. */
export function Lead({ children }: { children: ReactNode }) {
  return <P>{children}</P>;
}

function Note({ children }: { children: ReactNode }) {
  return <Text style={{ margin: "20px 0 0", fontSize: "13px", lineHeight: "20px", color: C.muted }}>{children}</Text>;
}

/** A padded table cell renders in Outlook too. */
function Cta({
  href,
  children,
  fallback = true,
  center = false,
}: {
  href: string;
  children: ReactNode;
  fallback?: boolean;
  center?: boolean;
}) {
  return (
    <>
      <table
        role="presentation"
        cellPadding={0}
        cellSpacing={0}
        align={center ? "center" : undefined}
        style={{ margin: center ? "8px auto 4px" : "8px 0 4px" }}
      >
        <tbody>
          <tr>
            <td
              style={{
                backgroundColor: C.saffron,
                borderRadius: "9999px",
                boxShadow: "0 12px 30px -8px rgba(240,107,26,0.7)",
              }}
            >
              <Link
                href={href}
                style={{
                  display: "inline-block",
                  padding: "15px 28px",
                  fontSize: "16px",
                  lineHeight: "22px",
                  fontWeight: 600,
                  color: "#FFFFFF",
                  textDecoration: "none",
                  borderRadius: "9999px",
                }}
              >
                {children}
              </Link>
            </td>
          </tr>
        </tbody>
      </table>
      {/* Some in-app mail browsers swallow the redirect. */}
      {fallback ? (
        <Text style={{ margin: "12px 0 0", fontSize: "12px", lineHeight: "18px", color: C.muted }}>
          Button not working? Copy this link into your browser:
          <br />
          <Link href={href} style={{ color: C.muted, wordBreak: "break-all" as const, userSelect: "all" as const }}>
            {href}
          </Link>
        </Text>
      ) : null}
    </>
  );
}

/** `copyLink`: the button opens our site with the sealed code, so the sender must pass `magicToken`. */
function Code({ value, copyLink = true }: { value: string; copyLink?: boolean }) {
  return (
    <>
      <Section style={{ backgroundColor: C.saffronWash, borderRadius: "16px", padding: "18px 12px", margin: "4px 0 8px", textAlign: "center" as const }}>
        <Text
          style={{
            margin: 0,
            fontSize: "34px",
            lineHeight: "40px",
            fontWeight: 700,
            letterSpacing: "0.3em",
            color: C.ink,
            fontVariantNumeric: "tabular-nums",
            userSelect: "all",
            WebkitUserSelect: "all",
          }}
        >
          {value}
        </Text>
      </Section>
      {/* Email can't copy to the clipboard. The link carries the code sealed (lib/auth/magic-code.ts), never in clear. */}
      {copyLink && (
        <Cta href={`${BASE}/magic-link?t={{magicToken}}`} fallback={false} center>
          Copy code
        </Cta>
      )}
    </>
  );
}

function Details({ rows }: { rows: [string, string][] }) {
  return (
    <Section style={{ backgroundColor: C.wash, borderRadius: "16px", padding: "6px 18px", margin: "4px 0 20px" }}>
      <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}>
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={k}>
              <td
                style={{
                  padding: "11px 12px 11px 0",
                  whiteSpace: "nowrap",
                  fontSize: "14px",
                  lineHeight: "20px",
                  color: C.muted,
                  borderTop: i === 0 ? "none" : `1px solid ${C.hairline}`,
                }}
              >
                {k}
              </td>
              <td
                align="right"
                style={{
                  padding: "11px 0",
                  fontSize: "14px",
                  lineHeight: "20px",
                  fontWeight: 600,
                  color: C.ink,
                  fontVariantNumeric: "tabular-nums",
                  borderTop: i === 0 ? "none" : `1px solid ${C.hairline}`,
                }}
              >
                {v}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function Features({ items }: { items: [string, string][] }) {
  return (
    <Section style={{ backgroundColor: C.wash, borderRadius: "16px", padding: "6px 18px", margin: "4px 0 24px" }}>
      <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}>
        <tbody>
          {items.map(([name, line], i) => (
            <tr key={name}>
              <td
                style={{
                  width: "34px",
                  padding: "14px 0",
                  verticalAlign: "top",
                  fontSize: "13px",
                  lineHeight: "22px",
                  fontWeight: 700,
                  letterSpacing: "0.1em",
                  color: C.saffron,
                  borderTop: i === 0 ? "none" : `1px solid ${C.hairline}`,
                }}
              >
                {String(i + 1).padStart(2, "0")}
              </td>
              <td style={{ padding: "14px 0", borderTop: i === 0 ? "none" : `1px solid ${C.hairline}` }}>
                <Text style={{ margin: 0, fontSize: "15px", lineHeight: "22px", fontWeight: 600, color: C.ink }}>{name}</Text>
                <Text style={{ margin: "2px 0 0", fontSize: "14px", lineHeight: "20px", color: C.muted }}>{line}</Text>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

/** Not an event template: seed content of the menu-reminder campaign, whose footer is appended at send time. */
export const MENU_REMINDER = {
  subject: "This week's menu is out — pick your meals",
  element: (
    <Layout preview="The menu for the week of {{weekLabel}} is live. Pick your meals before the cutoff.">
      <Eyebrow>This week's menu</Eyebrow>
      <Title lead="Your menu is" accent="out." />
      <Lead>The menu for the week of {"{{weekLabel}}"} is live. Pick your meals before the cutoff, or keep the default and we'll cook that.</Lead>
      <Cta href="{{url}}">Choose my meals</Cta>
      <Note>Swap dishes, change portions, move a tiffin to another day or send one day to a different address, all from your account.</Note>
    </Layout>
  ),
};

export const MENU_REMINDER_MEALS = {
  subject: "This week's menu is out — choose your meals",
  element: (
    <Layout preview="The menu for the week of {{weekLabel}} is live. Choose your meals before the cutoff.">
      <Eyebrow>This week's menu</Eyebrow>
      <Title lead="Your menu is" accent="out." />
      <Lead>The menu for the week of {"{{weekLabel}}"} is live. Choose your meals before the cutoff; we fill any you leave.</Lead>
      <Cta href="{{url}}">Choose my meals</Cta>
      <Note>Move a delivery or send it to a different address, all from your account.</Note>
    </Layout>
  ),
};

export interface EmailTemplate {
  event: string;
  subject: string;
  element: ReactNode;
  inApp?: { subject: string; body: string };
}

export const TEMPLATES: EmailTemplate[] = [
  {
    event: "email_verification_link",
    subject: "Confirm your TiffinGrab email",
    element: (
      <Layout preview="One tap and your TiffinGrab account is ready.">
        <Eyebrow>Welcome</Eyebrow>
        <Title lead="Confirm your" accent="email." />
        <Lead>One tap and your account is ready. You'll use this address to sign in and get delivery updates.</Lead>
        <Cta href="{{url}}">Confirm email</Cta>
        <Note>Didn't create a TiffinGrab account? You can ignore this email.</Note>
      </Layout>
    ),
  },
  {
    // Code leads the subject for autofill and notification previews.
    event: "email_otp_password_reset",
    subject: "{{otp}} is your TiffinGrab password reset code",
    element: (
      <Layout preview={`Your code is {{otp}}. It expires in ${OTP_TTL_MINUTES} minutes.`}>
        <Eyebrow>Password reset</Eyebrow>
        <Title lead="Reset your" accent="password." />
        <Lead>Enter this code to choose a new password.</Lead>
        <Code value="{{otp}}" />
        <Note>{`It expires in ${OTP_TTL_MINUTES} minutes. Didn't ask for this? Ignore it — your password stays the same.`}</Note>
      </Layout>
    ),
  },
  {
    event: "email_otp_verification",
    subject: "{{otp}} is your TiffinGrab verification code",
    element: (
      <Layout preview={`Your code is {{otp}}. It expires in ${OTP_TTL_MINUTES} minutes.`}>
        <Eyebrow>Verification</Eyebrow>
        <Title lead="Here's your" accent="code." />
        <Lead>Enter this code to continue.</Lead>
        <Code value="{{otp}}" />
        <Note>{`It expires in ${OTP_TTL_MINUTES} minutes. Didn't request it? You can ignore this email.`}</Note>
      </Layout>
    ),
  },
  {
    // Unlike the sign-in codes, kept out of the subject and preview: mail logs and lock screens show those.
    event: "whatsapp_link_code",
    subject: "Your code to connect WhatsApp to TiffinGrab",
    element: (
      <Layout preview={`Open this email for your code. It expires in ${OTP_TTL_MINUTES} minutes.`}>
        <Eyebrow>WhatsApp</Eyebrow>
        <Title lead="Connect your" accent="WhatsApp." />
        <Lead>Enter this code in your WhatsApp chat with TiffinGrab to manage your tiffins there.</Lead>
        <Code value="{{otp}}" copyLink={false} />
        <Note>{`It expires in ${OTP_TTL_MINUTES} minutes. Only type this code in your own WhatsApp chat with TiffinGrab. Never share it. Didn't ask for it? Ignore this email.`}</Note>
      </Layout>
    ),
  },
  {
    event: "account_deletion_confirm",
    subject: "Your TiffinGrab account was deleted",
    element: (
      <Layout preview="Your TiffinGrab account has been deleted.">
        <Eyebrow>Account</Eyebrow>
        <Title lead="Your account was" accent="deleted." />
        <Lead>As you asked, we deleted your TiffinGrab account and signed you out everywhere. Your personal details are removed from it.</Lead>
        <Note>Didn't do this? Reply to this email right away and we'll look into it. You're always welcome to sign up again.</Note>
      </Layout>
    ),
  },
  {
    event: "password_changed",
    subject: "Your TiffinGrab password was changed",
    element: (
      <Layout preview="If this was you, there's nothing to do.">
        <Eyebrow>Security</Eyebrow>
        <Title lead="Your password was" accent="changed." />
        <Lead>The password on your TiffinGrab account was just changed. If that was you, there's nothing to do.</Lead>
        <Cta href={`${BASE}/forgot-password`}>Reset password</Cta>
        <Note>Didn't change it? Reset your password now, then let us know from Help &amp; support.</Note>
      </Layout>
    ),
  },
  {
    event: "new_login_alert",
    subject: "New sign-in to your TiffinGrab account",
    element: (
      <Layout preview="A new sign-in to your account was detected.">
        <Eyebrow>Security</Eyebrow>
        <Title lead="New sign-in to your" accent="account." />
        <Details
          rows={[
            ["When", "{{when}}"],
            ["IP address", "{{ip}}"],
            ["Device", "{{userAgent}}"],
          ]}
        />
        <P>If this was you, there's nothing to do. If not, reset your password right away.</P>
        <Cta href={`${BASE}/forgot-password`}>Reset password</Cta>
      </Layout>
    ),
  },
  {
    event: "staff_invitation",
    subject: "You've been invited to TiffinGrab",
    element: (
      <Layout preview="You've been invited to join the TiffinGrab team as {{role}}.">
        <Eyebrow>Team invite</Eyebrow>
        <Title lead="Join the TiffinGrab" accent="team." />
        <Lead>
          You've been invited as <strong>{"{{role}}"}</strong>. The link below signs you in and sets up your access.
        </Lead>
        <Cta href="{{inviteUrl}}">Accept invitation</Cta>
        <Note>This invite expires in 7 days.</Note>
      </Layout>
    ),
  },
  {
    event: "customer_invitation",
    subject: "Welcome to the new TiffinGrab",
    element: (
      <Layout preview="Your tiffin. Your rules. Pick meals, move a tiffin, change an address, any day, in a few taps.">
        <Eyebrow>Now live · Your account</Eyebrow>
        <Title lead="Your tiffin. Your" accent="rules." />
        <Lead>
          Welcome to the new TiffinGrab. Everything about your tiffin now lives in one place, and you can change it
          yourself, any day, in a few taps.
        </Lead>
        <Features
          items={[
            ["Subscribe to a bundle", "Choose a meal size, set your delivery days and start in minutes."],
            ["Edit your menu", "Pick tomorrow's meal tonight. Swap dishes, change portions or keep the default."],
            ["Reschedule any tiffin", "Away for a day? Move it to another day. Same meal, nothing wasted."],
            ["Change address for a day", "At the office on Wednesday? Send just that tiffin there. The rest stays put."],
            ["Enjoy wallet money", "Your balance is always in view at the top of your account."],
          ]}
        />
        <Cta href="{{url}}">Log in &amp; take control</Cta>
        <Note>
          This link signs you in once and works for 7 days. After that, sign in anytime with a code sent to this email,
          no password needed. Questions? Just reply to this email.
        </Note>
      </Layout>
    ),
  },
  {
    event: "payment_reminder",
    subject: "Your TiffinGrab payment is still pending",
    element: (
      <Layout preview="{{payment.instructions}}">
        <Eyebrow>Payment pending</Eyebrow>
        <Title lead="Your payment is still" accent="pending." />
        <Lead>Hi {"{{payment.customerName}}"}, we haven't received this payment yet.</Lead>
        <Details
          rows={[
            ["Amount", "{{payment.amount}}"],
            ["Order", "{{payment.orderCode}}"],
            ["Method", "{{payment.method}}"],
          ]}
        />
        <P>{"{{payment.instructions}}"}</P>
        <Cta href="{{payment.url}}">{"{{payment.action}}"}</Cta>
        <Note>
          This link signs you in once and works for 7 days. After that, sign in with a code sent to this email and open
          Finances → Bills.
        </Note>
      </Layout>
    ),
  },
  {
    event: "payment_received",
    subject: "We received your TiffinGrab payment details",
    element: (
      <Layout preview="We'll confirm your payment shortly.">
        <Eyebrow>Payment received</Eyebrow>
        <Title lead="Thanks, we've got your" accent="details." />
        <Lead>Hi {"{{payment.customerName}}"}, our team will check your payment and email you once it's confirmed.</Lead>
        <Details
          rows={[
            ["Amount", "{{payment.amount}}"],
            ["Order", "{{payment.orderCode}}"],
            ["Method", "{{payment.method}}"],
          ]}
        />
        <Cta href={`${BASE}/me/wallet?tab=bills`}>View my bills</Cta>
      </Layout>
    ),
  },
  {
    event: "payment_approved",
    subject: "Payment confirmed — your TiffinGrab plan is set",
    element: (
      <Layout preview="Your payment is confirmed and your plan is set.">
        <Eyebrow>Payment confirmed</Eyebrow>
        <Title lead="You're all" accent="set." />
        <Lead>Hi {"{{payment.customerName}}"}, your payment of {"{{payment.amount}}"} is confirmed.</Lead>
        <Details
          rows={[
            ["Order", "{{payment.orderCode}}"],
            ["Paid with", "{{payment.paidWith}}"],
            ["Starts", "{{payment.startDate}}"],
            ["Duration", "{{payment.durationWeeks}} weeks"],
            ["Delivery days", "{{payment.deliveryDays}}"],
          ]}
        />
        {/* Empty for non-card payments, so it takes no space. */}
        <Text style={{ margin: 0, fontSize: "13px", lineHeight: "20px", color: C.muted }}>{"{{payment.receiptLines}}"}</Text>
        <Cta href={`${BASE}/me/deliveries`}>View my deliveries</Cta>
      </Layout>
    ),
  },
  {
    event: "order_complimentary",
    subject: "A free tiffin is on us",
    inApp: { subject: "A free tiffin is on us", body: "Complimentary tiffin on {{order.date}}. {{order.reason}}" },
    element: (
      <Layout preview="We added a complimentary tiffin to your plan.">
        <Eyebrow>Complimentary tiffin</Eyebrow>
        <Title lead="This one is" accent="on us." />
        <Lead>Hi {"{{order.customerName}}"}, we added a free tiffin to your plan.</Lead>
        <Details
          rows={[
            ["Delivery", "{{order.date}}"],
            ["Order", "{{order.code}}"],
            ["Why", "{{order.reason}}"],
          ]}
        />
        <Cta href={`${BASE}/me/deliveries`}>View my deliveries</Cta>
      </Layout>
    ),
  },
  {
    event: "holiday_declared",
    subject: "We are closed on {{order.date}}",
    inApp: { subject: "Closed on {{order.date}}: {{order.holidayName}}", body: "{{order.outcome}}" },
    element: (
      <Layout preview="You keep every tiffin.">
        <Eyebrow>Holiday</Eyebrow>
        <Title lead="We are closed for" accent="{{order.holidayName}}." />
        <Lead>Hi {"{{order.customerName}}"}, our kitchen is closed on {"{{order.date}}"}. You keep every tiffin and there is nothing you need to do.</Lead>
        <P>{"{{order.outcome}}"}</P>
        <Details
          rows={[
            ["Closed", "{{order.date}}"],
            ["Order", "{{order.code}}"],
          ]}
        />
        <Cta href={`${BASE}/me/deliveries`}>View my deliveries</Cta>
      </Layout>
    ),
  },
  {
    event: "holiday_removed",
    subject: "An update on {{order.date}}",
    inApp: { subject: "An update on {{order.date}}", body: "{{order.outcome}}" },
    element: (
      <Layout preview="An earlier closure notice has changed.">
        <Eyebrow>Update</Eyebrow>
        <Title lead="An update on" accent="{{order.date}}." />
        <Lead>Hi {"{{order.customerName}}"}, we told you our kitchen would be closed on {"{{order.date}}"} for {"{{order.holidayName}}"}.</Lead>
        <P>{"{{order.outcome}}"}</P>
        <Details rows={[["Order", "{{order.code}}"]]} />
        <Cta href={`${BASE}/me/deliveries`}>View my deliveries</Cta>
      </Layout>
    ),
  },
  {
    event: "cutoff_changed",
    subject: "An update to your cutoff time",
    inApp: { subject: "Cutoff time update", body: "{{cutoff.outcome}}" },
    element: (
      <Layout preview="Check when changes close for your deliveries.">
        <Eyebrow>Cutoff time</Eyebrow>
        <Title lead="Changes close at" accent="{{cutoff.newTime}}." />
        <Lead>Hi {"{{cutoff.customerName}}"}, here is when changes close for your deliveries.</Lead>
        <P>{"{{cutoff.outcome}}"}</P>
        <Cta href={`${BASE}/me/deliveries`}>View my deliveries</Cta>
      </Layout>
    ),
  },
  {
    event: "order_renewal_reminder",
    subject: "Your last tiffin is {{order.lastTiffinWhen}} — renew in 1 tap",
    element: (
      <Layout preview="Same meal, new dates. Renew in one tap.">
        <Eyebrow>Your plan</Eyebrow>
        <Title lead="Keep your tiffins" accent="coming." />
        <Lead>Hi {"{{order.customerName}}"}, your {"{{order.mealSize}}"} plan ends {"{{order.lastTiffinWhen}}"}.</Lead>
        <Details
          rows={[
            ["Last tiffin", "{{order.lastTiffin}}"],
            ["Order", "{{order.code}}"],
          ]}
        />
        <Cta href={`${BASE}/me/renew`}>Renew in 1 tap</Cta>
        <Note>Same meal, new dates. You can change the start date and number of weeks before you pay.</Note>
      </Layout>
    ),
  },
  {
    event: "order_renewal_reminder_meals",
    subject: "Your last meals arrive {{order.lastTiffinWhen}}",
    element: (
      <Layout preview="Same meals a week, new dates.">
        <Eyebrow>Your plan</Eyebrow>
        <Title lead="Keep your meals" accent="coming." />
        <Lead>Hi {"{{order.customerName}}"}, your {"{{order.mealSize}}"} plan ends {"{{order.lastTiffinWhen}}"}.</Lead>
        <Details
          rows={[
            ["Last delivery", "{{order.lastTiffin}}"],
            ["Order", "{{order.code}}"],
          ]}
        />
        <Cta href={`${BASE}/me/renew?mode={{order.mode}}`}>Renew my plan</Cta>
        <Note>Same number of meals a week, new dates. You choose the dishes again for the new plan.</Note>
      </Layout>
    ),
  },
  {
    event: "order_receipt",
    subject: "Your TiffinGrab receipt for order {{order.code}}",
    element: (
      <Layout preview="Your receipt is attached as a PDF.">
        <Eyebrow>Receipt</Eyebrow>
        <Title lead="Here's your" accent="receipt." />
        <Lead>Hi {"{{order.customerName}}"}, your receipt for order {"{{order.code}}"} ({"{{order.mealSize}}"}) is attached as a PDF.</Lead>
        <Cta href={`${BASE}/me/wallet?tab=bills`}>View my bills</Cta>
        <Note>It lists the order, any add-ons, and every payment with its method and transaction ID.</Note>
      </Layout>
    ),
  },
  {
    event: "order_completed",
    subject: "Your TiffinGrab plan is complete",
    element: (
      <Layout preview="Every tiffin on your plan has been delivered.">
        <Eyebrow>Plan complete</Eyebrow>
        <Title lead="Every tiffin is" accent="delivered." />
        <Lead>Hi {"{{order.customerName}}"}, every tiffin on order {"{{order.code}}"} has been delivered. Thanks for eating with us.</Lead>
        <Cta href={`${BASE}/me/renew`}>Renew my plan</Cta>
        <Note>Same meal, new dates. You can change the start date and number of weeks before you pay.</Note>
      </Layout>
    ),
  },
  {
    event: "order_cancelled",
    subject: "Your TiffinGrab order {{order.code}} was cancelled",
    element: (
      <Layout preview="Your order has been cancelled.">
        <Eyebrow>Order</Eyebrow>
        <Title lead="Your order was" accent="cancelled." />
        <Lead>Hi {"{{order.customerName}}"}, order {"{{order.code}}"} has been cancelled and no more tiffins will be delivered for it.</Lead>
        <Cta href={`${BASE}/me/deliveries`}>View my deliveries</Cta>
        <Note>Questions? Just reply to this email.</Note>
      </Layout>
    ),
  },
  {
    event: "refund_issued",
    subject: "Your TiffinGrab refund of {{payment.amount}}",
    element: (
      <Layout preview="We refunded your payment.">
        <Eyebrow>Refund</Eyebrow>
        <Title lead="Your refund is" accent="on its way." />
        <Lead>Hi {"{{payment.customerName}}"}, we refunded part or all of your payment.</Lead>
        <Details
          rows={[
            ["Refunded", "{{payment.amount}}"],
            ["Order", "{{payment.orderCode}}"],
          ]}
        />
        <Cta href={`${BASE}/me/wallet?tab=bills`}>View my bills</Cta>
        <Note>Card refunds can take a few business days to show on your statement.</Note>
      </Layout>
    ),
  },
  {
    event: "wallet_redeemed",
    subject: "{{wallet.coins}} coins applied to your TiffinGrab order",
    element: (
      <Layout preview="Your coins were applied to your order.">
        <Eyebrow>Wallet</Eyebrow>
        <Title lead="Coins" accent="applied." />
        <Lead>Hi {"{{wallet.customerName}}"}, we applied your coins to order {"{{wallet.orderCode}}"}.</Lead>
        <Details
          rows={[
            ["Coins spent", "{{wallet.coins}}"],
            ["Value", "{{wallet.value}}"],
            ["Order", "{{wallet.orderCode}}"],
          ]}
        />
        <Cta href={`${BASE}/me/wallet`}>View my wallet</Cta>
      </Layout>
    ),
  },
  {
    event: "ticket_reply",
    subject: "New reply on your TiffinGrab ticket",
    element: (
      <Layout preview="Our team replied to {{ticket.subject}}.">
        <Eyebrow>Support</Eyebrow>
        <Title lead="We replied to your" accent="ticket." />
        <Lead>Our team replied to your ticket "{"{{ticket.subject}}"}".</Lead>
        <Cta href={`${BASE}/me/support/{{ticket.code}}`}>Read the reply</Cta>
      </Layout>
    ),
  },
  {
    event: "ticket_resolved",
    subject: "Your TiffinGrab ticket was resolved",
    element: (
      <Layout preview="Your ticket has been marked resolved.">
        <Eyebrow>Support</Eyebrow>
        <Title lead="Your ticket is" accent="resolved." />
        <Lead>We marked your ticket "{"{{ticket.subject}}"}" as resolved.</Lead>
        <Cta href={`${BASE}/me/support/{{ticket.code}}`}>View the ticket</Cta>
        <Note>Still need help? Open it and let us know, or start a new ticket.</Note>
      </Layout>
    ),
  },
  {
    event: "inquiry_converted",
    subject: "Welcome to TiffinGrab",
    element: (
      <Layout preview="Your order is set up.">
        <Eyebrow>Welcome</Eyebrow>
        <Title lead="Welcome to Tiffin" accent="Grab." />
        <Lead>Hi {"{{order.customerName}}"}, we set up order {"{{order.code}}"} for you. Sign in to pick meals, move a tiffin or change an address any day.</Lead>
        <Cta href={`${BASE}/me/deliveries`}>View my deliveries</Cta>
        <Note>Questions? Just reply to this email.</Note>
      </Layout>
    ),
  },
];
