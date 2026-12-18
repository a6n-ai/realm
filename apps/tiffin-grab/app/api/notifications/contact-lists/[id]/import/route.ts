import { problem } from "@foundry/routes";
import { importMappingSchema, MAX_IMPORT_BYTES } from "@relay/engine";
import { importContactListMembers } from "@/lib/wire/campaign-routes.d1";
import { adminIdRoute } from "@/lib/notifications/admin-route";

export const POST = adminIdRoute(async (req, id) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return problem(400, "Missing file");
  if (file.size > MAX_IMPORT_BYTES) return problem(413, "File is larger than 5MB");
  let mappingInput: unknown;
  try {
    mappingInput = JSON.parse(String(form.get("mapping") ?? "{}"));
  } catch {
    return problem(400, "Invalid column mapping");
  }
  const mapping = importMappingSchema.safeParse(mappingInput);
  if (!mapping.success) return problem(400, "Invalid column mapping");
  return importContactListMembers(id, file, mapping.data);
});
