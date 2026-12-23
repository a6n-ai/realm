import { ValidationError, phoneSchema, emailSchema } from "@foundry/commons";
import { matchZone } from "@/lib/catalog/postal";
import type { ConversionInput } from "@/lib/services/tracking-core";
import { siteForPlanType, type Brand } from "@/lib/brand";
import { planTypeForHost } from "@/lib/routing/apex";
import { headers } from "@/lib/web/headers";

export interface ContactInput {
  fullName: string;
  phone: string;
  email: string;
  postalCode?: string;
  message?: string;
  company?: string; // honeypot — real users never see/fill this
  /** Shared with the browser Lead so Meta counts the form once. */
  eventId?: string | null;
  eventSourceUrl?: string | null;
  /** Turnstile token from the browser. Checked by the public action, not here. */
  captchaToken?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The site of the host the form was sent from (health.* is HealthGrab). Outside a request: the main site. */
async function hostSite(): Promise<Brand> {
  try {
    return siteForPlanType(planTypeForHost((await headers()).get("host")));
  } catch {
    return "tiffingrab";
  }
}

// Unguarded: only for server callers that already passed their own gate (checkout's waitlist branch).
// Public browser callers go through createWebsiteInquiry in contact-actions.ts.
export type IntakeDeps = {
  phoneCountry: () => Promise<Parameters<typeof phoneSchema>[0]>;
  zones: () => Promise<Parameters<typeof matchZone>[1]>;
  createOrFold: (values: Record<string, unknown>, opts: { details: Record<string, unknown> }) => Promise<{ inquiry: { publicId: string }; outcome: string }>;
  trackConversion: (input: ConversionInput, opts: { withRequest?: boolean }) => void;
};

export function intakeWith(deps: IntakeDeps) {
  return async function recordWebsiteInquiry(input: ContactInput, opts?: { detailsSource?: "website" | "waitlist"; site?: Brand }): Promise<{ ok: true; waitlisted: boolean }> {
  // Honeypot: a filled hidden field means a bot — accept silently, write nothing.
  if (input.company && input.company.trim() !== "") return { ok: true, waitlisted: false };

  const fullName = input.fullName.trim();
  if (!fullName) throw new ValidationError("Name is required");
  const parsedPhone = phoneSchema(await deps.phoneCountry()).safeParse(input.phone.trim());
  if (!parsedPhone.success) throw new ValidationError("Invalid phone number");
  const phone = parsedPhone.data;
  // Rejected here because InquiriesService.create throws "Email is required", which would surface as a generic failure.
  if (!input.email?.trim()) throw new ValidationError("Email is required");
  const parsedEmail = emailSchema.safeParse(input.email.trim());
  if (!parsedEmail.success) throw new ValidationError("Enter a valid email");
  const email = parsedEmail.data;

  let servedZone: string | null = null;
  const hasPostal = !!input.postalCode?.trim();
  if (hasPostal) {
    servedZone = matchZone(input.postalCode!, await deps.zones())?.name ?? null;
  }
  const waitlisted = hasPostal ? servedZone === null : false;

  const { inquiry, outcome } = await deps.createOrFold({
    fullName,
    phone,
    email,
    sourceKey: "website",
    postalCode: input.postalCode?.trim() || undefined,
    notes: input.message?.trim() || null,
  }, { details: { source: opts?.detailsSource ?? "website" } });
  // A repeat contact is the same lead: a second Lead event would double-count it at Meta and Google.
  if (outcome === "folded") return { ok: true, waitlisted };

  const eventId = input.eventId?.trim() ?? "";
  deps.trackConversion(
    {
      site: opts?.site ?? (await hostSite()),
      eventName: "Lead",
      eventId: UUID_RE.test(eventId) ? eventId : `lead:${inquiry.publicId}`,
      sourceUrl: input.eventSourceUrl,
      user: { email, phone, fullName },
      customData: waitlisted ? { content_name: "waitlist" } : undefined,
    },
    { withRequest: true },
  );

  return { ok: true, waitlisted };
  };
}
