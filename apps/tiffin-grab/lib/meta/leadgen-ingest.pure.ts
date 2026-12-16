/** Inquiries source / subsource for Meta Instant Forms. Sub-status stays unset, which is New. */
export const INSTANT_FORMS_SOURCE = "facebook";
export const INSTANT_FORMS_SUBSOURCE = "instant_forms";
export const INSTANT_FORMS_LABEL = "Instant Forms";

const CONTACT_FIELDS = new Set([
  "email",
  "email_address",
  "phone_number",
  "phone",
  "mobile_number",
  "work_phone_number",
  "full_name",
  "fullname",
  "first_name",
  "last_name",
]);

export const POSTAL_FIELDS = ["postal_code", "post_code", "postcode", "zip_code", "zip"];

export function pickField(map: Record<string, string>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = map[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

export function formNotes(fieldData: Record<string, string>, droppedPhone?: string): string {
  const lines = ["Instant Forms"];
  if (droppedPhone) lines.push(`Phone: ${droppedPhone}`);
  for (const [key, value] of Object.entries(fieldData)) {
    if (CONTACT_FIELDS.has(key) || !value.trim()) continue;
    lines.push(`${key.replaceAll("_", " ")}: ${value.trim()}`);
  }
  return lines.join("\n");
}
