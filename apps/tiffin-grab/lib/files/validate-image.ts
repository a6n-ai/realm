import { ValidationError } from "@foundry/commons";
import { sniffUploadImage } from "@foundry/commons/util/image-sniff";
import { protectThumbnail } from "@/lib/files/protect-thumbnail";
import { MAX_IMAGE_BYTES } from "@/lib/files/upload";

const bytesOf = async (f: File): Promise<Uint8Array> => new Uint8Array(await f.arrayBuffer());

export type ValidatedImage = {
  name: string;
  thumbName: string;
  origBytes: Uint8Array;
  origType: string;
  thumbBytes: Uint8Array;
  thumbType: string;
};

/** Size, sniff (the bytes, not File.type, which only reflects the file name) and protect the thumbnail. Stores nothing. */
export async function validatedImageUpload(orig: File, thumb: File, tooBigMessage: string): Promise<ValidatedImage> {
  if (orig.size > MAX_IMAGE_BYTES) throw new ValidationError(tooBigMessage);
  if (thumb.size > MAX_IMAGE_BYTES) throw new ValidationError("Bad thumbnail");
  const origBytes = await bytesOf(orig);
  const thumbBytes = await bytesOf(thumb);
  const origType = sniffUploadImage(origBytes);
  const thumbType = sniffUploadImage(thumbBytes);
  if (!origType) throw new ValidationError("Only PNG, JPEG, WebP or GIF images are allowed");
  if (!thumbType) throw new ValidationError("Bad thumbnail");
  const prot = await protectThumbnail(thumbBytes, thumbType);
  return { name: orig.name, thumbName: thumb.name, origBytes, origType, thumbBytes: prot.bytes, thumbType: prot.contentType };
}
