import type { AudienceProp, AudienceSlot } from "@relay/ui";
import { ACTIVE_CUSTOMERS } from "../../lib/campaigns/audience";

/** Gharka's one app audience: customers with a running order. The value is what Relay hands back to the audience entrypoint. */
export function AudienceFields({ value, onChange, readOnly }: AudienceSlot) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <input
        id="campaign-aud-active"
        type="radio"
        name="campaign-audience"
        className="mt-1 size-4 accent-primary"
        checked={value === ACTIVE_CUSTOMERS}
        disabled={readOnly}
        onChange={() => onChange(ACTIVE_CUSTOMERS)}
      />
      <label htmlFor="campaign-aud-active">
        Active customers
        <span className="block text-muted-foreground">Customers with a running order who have paid at least once and have an email.</span>
      </label>
    </div>
  );
}

export const audienceSlot: AudienceProp = { render: (slot) => <AudienceFields {...slot} /> };
