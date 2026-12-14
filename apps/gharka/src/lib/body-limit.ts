// Four 5 MB photos plus thumbnails and fields; the workbook import is under 5 MB.
export const MAX_FORM_BYTES = 23 * 1024 * 1024;

/** A form body is read whole into memory, so its size is settled from the header before anything reads it. */
export function refuseBody(request: Request): Response | null {
  const type = request.headers.get("content-type")?.toLowerCase() ?? "";
  // Both types TanStack hands to request.formData().
  if (request.method !== "POST" || !(type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded"))) return null;
  const length = request.headers.get("content-length");
  if (!length) return new Response("Length required", { status: 411 });
  return Number(length) <= MAX_FORM_BYTES ? null : new Response("Request too large", { status: 413 });
}
