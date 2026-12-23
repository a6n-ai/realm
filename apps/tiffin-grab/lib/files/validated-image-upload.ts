import { nanoid } from "nanoid";
import { securedFilesService } from "@/lib/files/index.d1";
import { sanitizeFilename } from "@/lib/files/upload";
import type { ValidatedImage } from "@/lib/files/validate-image";

export { validatedImageUpload, type ValidatedImage } from "@/lib/files/validate-image";

export async function storeImageUpload(folder: string, c: ValidatedImage): Promise<{ path: string; thumbPath: string; name: string }> {
  const base = `${folder}/${nanoid()}`;
  const origDetail = await securedFilesService().create(`${base}/orig-${sanitizeFilename(c.name)}`, c.origBytes, { contentType: c.origType });
  const thumbDetail = await securedFilesService().create(`${base}/thumb-${sanitizeFilename(c.thumbName)}`, c.thumbBytes, { contentType: c.thumbType });
  return { path: origDetail.filePath, thumbPath: thumbDetail.filePath, name: c.name };
}
