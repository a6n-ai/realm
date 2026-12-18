import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { inquiriesService } from "@/lib/wire/inquiries.d1";
import { appPhoneCountry } from "@/lib/services/contact";
import { trackConversion } from "@/lib/services/tracking.d1";
import { intakeWith } from "./inquiry-intake-core";

export type { ContactInput } from "./inquiry-intake-core";

export const recordWebsiteInquiry = intakeWith({
  phoneCountry: appPhoneCountry,
  zones: async () => (await loadCatalogSnapshot()).zones,
  createOrFold: (values, opts) => inquiriesService.createOrFold(values, opts),
  trackConversion,
});
