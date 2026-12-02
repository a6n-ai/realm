import { ValidationError } from "@foundry/commons";
import { z } from "zod";
import { MAX_KEY_FILE_BYTES } from "./upload";

export type ServiceAccount = { projectId: string; clientEmail: string; privateKey: string };

// token_uri is deliberately not read: a crafted file must not choose where the signed assertion goes.
const fileSchema = z.object({
  type: z.literal("service_account", { error: "This is not a service account key file" }),
  project_id: z.string({ error: "project_id is missing" }).regex(/^[a-z0-9.:-]{4,100}$/, "project_id is not valid"),
  client_email: z
    .string({ error: "client_email is missing" })
    .regex(/^[^@\s]+@[^@\s]+\.gserviceaccount\.com$/, "client_email is not a service account address"),
  private_key: z.string({ error: "private_key is missing" }).startsWith("-----BEGIN PRIVATE KEY-----", "private_key is not a PEM key"),
});

export function parseServiceAccount(raw: string): ServiceAccount {
  if (raw.length > MAX_KEY_FILE_BYTES) throw new ValidationError("That file is too large to be a service account key");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    // The parse error would quote the file, which may hold a key.
    throw new ValidationError("That file is not JSON");
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "This is not a service account key file");
  const f = parsed.data;
  return { projectId: f.project_id, clientEmail: f.client_email, privateKey: f.private_key };
}
