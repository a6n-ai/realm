import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import type { PaymentProof } from "@/db/d1/schema/orders";
import { securedFilesD1, storeImageUploadD1, type FilesD1 } from "@/lib/files/files.d1";
import { validatedImageUpload } from "@/lib/files/validate-image";

const asFile = (entry: FormDataEntryValue | null): File | null => (entry instanceof File && entry.size > 0 ? entry : null);

/** One proof image for a payment claim: the original and a protected thumbnail, both secured. Null when no file was attached. */
export async function uploadPaymentProofD1(
  db: Db,
  paymentId: string,
  origEntry: FormDataEntryValue | null,
  thumbEntry: FormDataEntryValue | null,
  files: FilesD1 = securedFilesD1(db),
): Promise<PaymentProof | null> {
  const orig = asFile(origEntry);
  if (!orig) return null;
  const thumb = asFile(thumbEntry);
  if (!thumb) throw new ValidationError("Payment screenshot thumbnail missing");
  const checked = await validatedImageUpload(orig, thumb, "Screenshot must be 5 MB or smaller");
  return storeImageUploadD1(files, `payments/${paymentId}`, checked);
}
