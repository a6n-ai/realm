import { ValidationError } from "@foundry/commons";

export const MAX_KEY_FILE_BYTES = 20_000;

// The file travels inside FormData: `next dev` logs Server Function arguments, and a string would put the key in that log.
export function keyUpload(file: File): FormData {
  const form = new FormData();
  form.set("key", file);
  return form;
}

export async function readKeyUpload(form: FormData): Promise<string> {
  const file = form instanceof FormData ? form.get("key") : null;
  if (!(file instanceof File)) throw new ValidationError("Choose a key file");
  if (file.size > MAX_KEY_FILE_BYTES) throw new ValidationError("That file is too large to be a service account key");
  return file.text();
}
